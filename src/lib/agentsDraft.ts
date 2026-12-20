import type { Pipeline, PipelineAgent, PipelineStation } from '../api/types';

// A draft of changes to forge's pipeline, made on the Agents page. Forge cannot save its pipeline:
// the draft goes to the board as one ticket, whose pull request changes the pipeline file.

export type Loop = PipelineStation['key'];
export type Role = 'work' | 'check' | 'advise';
export interface Member {
  agent: PipelineAgent;
  role: Role;
  on: boolean;
  /** The agent's skills switched off in the draft. */
  off?: string[];
}
export type Loops = Partial<Record<Loop, Member[]>>;

const RANK: Record<Role, number> = { work: 0, check: 1, advise: 2 };
const NOUN: Record<Role, string> = { work: 'worker', check: 'check', advise: 'advisor' };
const LIST: Record<Role, string> = { work: 'work', check: 'checks', advise: 'advisors' };

/** A station's agents round its ring: the worker first, then its checks, then its advisors. */
export const membersOf = (station: PipelineStation): Member[] => [
  { agent: station.work, role: 'work', on: true },
  ...(station.checks ?? []).map((agent) => ({
    agent,
    role: 'check' as const,
    on: agent.enabled !== false,
  })),
  ...(station.advisors ?? []).map((agent) => ({
    agent,
    role: 'advise' as const,
    on: agent.enabled !== false,
  })),
];

export const loopsOf = (pipeline: Pipeline): Loops =>
  Object.fromEntries(pipeline.stations.map((s) => [s.key, membersOf(s)]));

/** Keeps the worker first, then the checks, then the advisors, each in its own order. */
export const grouped = (list: Member[]): Member[] =>
  list.slice().sort((a, b) => RANK[a.role] - RANK[b.role]);

/**
 * The kind an agent takes where it is dropped: among the checks it is a check, among the advisors
 * an advisor; between the two groups it keeps its own. `to` is its place in the list without it.
 */
export function roleAt(list: Member[], name: string, to: number, role: Role): Role {
  const rest: Member[] = list.filter((m) => m.agent.name !== name);
  if (rest[to]?.role === 'check') return 'check';
  if (rest[to - 1]?.role === 'advise') return 'advise';
  return role;
}

export const move = (list: Member[], name: string, to: number): Member[] => {
  const next = list.filter((m) => m.agent.name !== name);
  const member = list.find((m) => m.agent.name === name);
  if (member) next.splice(to, 0, member);
  return next;
};

/** An agent's name in the pipeline file, from its title: lowercase snake_case. */
export const nameOf = (title: string): string => {
  const name = title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[a-z]/.test(name) ? name : `agent_${name}`;
};

export type ChangeKind = 'add' | 'remove' | 'order' | 'role' | 'prompt' | 'on' | 'skill';
export interface Change {
  key: string;
  loop: Loop;
  kind: ChangeKind;
  /** The agent's name; for `order`, empty. */
  name: string;
  skill?: string;
  text: string;
}

const byName = (list: Member[], name: string) => list.find((m) => m.agent.name === name);
export const isOff = (m: Member, skill: string): boolean => m.off?.includes(skill) ?? false;
const kept = (list: Member[], other: Member[]): string =>
  list
    .filter((m) => byName(other, m.agent.name))
    .map((m) => m.agent.name)
    .join();

/** One loop's changes: each can be undone on its own. */
function loopChanges(loop: Loop, was: Member[], now: Member[]): Change[] {
  const out: Change[] = [];
  const add = (kind: ChangeKind, name: string, text: string, skill?: string) =>
    out.push({ key: [kind, loop, name, skill].join(':'), loop, kind, name, skill, text });

  for (const m of now)
    if (!byName(was, m.agent.name)) add('add', m.agent.name, `Added ${m.agent.title}`);
  for (const m of was)
    if (!byName(now, m.agent.name)) add('remove', m.agent.name, `Removed ${m.agent.title}`);
  if (kept(was, now) !== kept(now, was)) add('order', '', `New order in the ${loop} loop`);
  for (const m of now) {
    const b = byName(was, m.agent.name);
    if (!b) continue;
    const title = m.agent.title;
    if (m.agent.system_prompt !== b.agent.system_prompt)
      add('prompt', m.agent.name, `Edited ${title}'s prompt`);
    if (m.role !== b.role)
      add('role', m.agent.name, `Made ${title} ${m.role === 'check' ? 'a check' : 'an advisor'}`);
    if (m.on !== b.on) add('on', m.agent.name, `Turned ${title} ${m.on ? 'on' : 'off'}`);
    for (const { name } of m.agent.skills)
      if (isOff(m, name) !== isOff(b, name))
        add(
          'skill',
          m.agent.name,
          `Turned ${name} ${isOff(m, name) ? 'off' : 'on'} for ${title}`,
          name,
        );
  }
  return out;
}

export const changesOf = (base: Loops, draft: Loops): Change[] =>
  (Object.keys(base) as Loop[]).flatMap((loop) =>
    loopChanges(loop, base[loop] ?? [], draft[loop] ?? []),
  );

/** The draft without one of its changes. */
export function undo(base: Loops, draft: Loops, change: Change): Loops {
  const was: Member[] = base[change.loop] ?? [];
  const b: Member | undefined = byName(was, change.name);
  let now: Member[] = draft[change.loop] ?? [];
  const edit = (fn: (m: Member) => Member) =>
    (now = now.map((m) => (m.agent.name === change.name ? fn(m) : m)));
  const at = (m: Member): number => {
    const i = was.findIndex((x) => x.agent.name === m.agent.name);
    return i < 0 ? was.length : i;
  };

  if (change.kind === 'add') now = now.filter((m) => m.agent.name !== change.name);
  if (change.kind === 'remove' && b) {
    // Back after the agent it followed, so the loop's other moves stay.
    const i: number = now.findLastIndex((m) => at(m) < at(b));
    now = grouped(now.toSpliced(i + 1, 0, b));
  }
  if (change.kind === 'order') now = grouped(now.slice().sort((x, y) => at(x) - at(y)));
  if (change.kind === 'prompt' && b)
    edit((m) => ({ ...m, agent: { ...m.agent, system_prompt: b.agent.system_prompt } }));
  if (change.kind === 'role' && b) now = grouped(edit((m) => ({ ...m, role: b.role })));
  if (change.kind === 'on' && b) edit((m) => ({ ...m, on: b.on }));
  if (change.kind === 'skill' && change.skill) {
    const skill: string = change.skill;
    edit((m) => ({
      ...m,
      off: isOff(m, skill) ? m.off?.filter((s) => s !== skill) : [...(m.off ?? []), skill],
    }));
  }
  return { ...draft, [change.loop]: now };
}

/** A prompt in a fence no line of it can close. */
const fenced = (text: string): string => {
  const ticks: string = '`'.repeat(
    Math.max(3, ...(text.match(/`+/g) ?? []).map((t) => t.length + 1)),
  );
  return `${ticks}text\n${text}\n${ticks}`;
};
const code = (names: readonly string[]): string => names.map((n) => `\`${n}\``).join(', ');

/** What the pipeline file needs for one change, in its own words. */
function stepOf(change: Change, now: Member[]): string {
  const m: Member | undefined = byName(now, change.name);
  const name = `\`${change.name}\``;
  const list = m ? `\`${LIST[m.role]}\`` : 'list';
  switch (change.kind) {
    case 'add':
      return `Add ${name}, a new ${m ? NOUN[m.role] : 'agent'} titled "${m?.agent.title}": define it with the description and system prompt below and list it in the station's ${list}${m?.on ? '' : ', and in its `off`'}${m ? `, so the ${LIST[m.role]} read ${code(now.filter((x) => x.role === m.role).map((x) => x.agent.name))}` : ''}.`;
    case 'remove':
      return `Take ${name} out of the station, and out of its \`off\` if it is listed there.`;
    case 'order':
      return `List ${(['check', 'advise'] as const)
        .map(
          (role) =>
            [LIST[role], now.filter((x) => x.role === role).map((x) => x.agent.name)] as const,
        )
        .filter(([, names]) => names.length)
        .map(([list, names]) => `the ${list} as ${code(names)}`)
        .join(' and ')}.`;
    case 'prompt':
      return `Replace the system prompt of ${name} with the one below.`;
    case 'on':
      return m?.on
        ? `Switch ${name} on: take it out of the station's \`off\`.`
        : `Switch ${name} off: list it in the station's \`off\`.`;
    case 'role':
      return m?.role === 'check'
        ? `Move ${name} from the station's \`advisors\` to its \`checks\`: it checks the work and can send it back.`
        : `Move ${name} from the station's \`checks\` to its \`advisors\`: it runs once, on the finished work, and never blocks.`;
    case 'skill':
      return m && isOff(m, change.skill ?? '')
        ? `Take the skill \`${change.skill}\` off ${name}.`
        : `Give ${name} the skill \`${change.skill}\` back.`;
  }
}

export interface DraftTicket {
  title: string;
  description: string;
  dod: string;
}

/** The ticket that asks for the draft: forge's agents make the pull request. */
export function ticketOf(changes: Change[], draft: Loops, config: string): DraftTicket {
  const loops: Loop[] = [...new Set(changes.map((c) => c.loop))];
  const sections: string[] = loops.map((loop) => {
    const now: Member[] = draft[loop] ?? [];
    const mine: Change[] = changes.filter((c) => c.loop === loop);
    const prompts: string[] = mine
      .filter((c) => c.kind === 'add' || c.kind === 'prompt')
      .map((c) => {
        const m = byName(now, c.name);
        const about = c.kind === 'add' ? `\n\nDescription: ${m?.agent.description}` : '';
        return `### \`${c.name}\`${about}\n\n${fenced(m?.agent.system_prompt ?? '')}`;
      });
    return [
      `## The ${loop} station`,
      mine.map((c) => `- ${stepOf(c, now)}`).join('\n'),
      ...prompts,
    ].join('\n\n');
  });
  const n: number = changes.length;
  const where: string =
    loops.length > 1
      ? `${loops.slice(0, -1).join(', ')} and ${loops.at(-1)} loops`
      : `${loops[0]} loop`;
  return {
    title: `Change the pipeline: ${n} change${n === 1 ? '' : 's'} in the ${where}`,
    description: [
      `Change forge's pipeline file, \`chart/forge/pipeline.yaml\` or the one this forge mounts in its place, as drafted on the Agents page from the pipeline forge serves now (config \`${config.slice(0, 12)}\`).`,
      ...sections,
    ].join('\n\n'),
    dod: [
      'The pipeline file has every change above and no other.',
      'Forge starts with the new file: it validates the pipeline at boot.',
      'After the rollout, GET /v1/pipeline serves the changed agents.',
    ].join('\n'),
  };
}
