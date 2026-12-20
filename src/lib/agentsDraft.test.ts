import { expect, it } from 'vitest';
import type { PipelineAgent } from '../api/types';
import {
  changesOf,
  grouped,
  move,
  nameOf,
  roleAt,
  ticketOf,
  undo,
  type Loops,
  type Member,
} from './agentsDraft';

const agent = (name: string, prompt = `Prompt of ${name}.`): PipelineAgent => ({
  name,
  title: name.toUpperCase(),
  description: `What ${name} does`,
  system_prompt: prompt,
  skills: [{ name: 'team_standards', description: '', content: '' }],
});
const member = (name: string, role: Member['role'], on = true): Member => ({
  agent: agent(name),
  role,
  on,
});
const BASE: Loops = {
  build: [
    member('builder', 'work'),
    member('a', 'check'),
    member('b', 'check'),
    member('c', 'advise'),
  ],
  review: [member('reviewer', 'work')],
};

it('finds no change in an untouched draft', () => {
  expect(changesOf(BASE, BASE)).toEqual([]);
});

it('lists each change once, and undoing each one brings back the pipeline', () => {
  const build = BASE.build!;
  const draft: Loops = {
    ...BASE,
    build: [
      ...move(build, 'b', 1)
        .slice(0, 3)
        .map((m) =>
          m.agent.name === 'a'
            ? {
                ...m,
                on: false,
                off: ['team_standards'],
                agent: { ...m.agent, system_prompt: 'New.' },
              }
            : m,
        ),
      member('new_one', 'advise'),
    ],
  };
  const changes = changesOf(BASE, draft);
  expect(changes.map((c) => c.text)).toEqual([
    'Added NEW_ONE',
    'Removed C',
    'New order in the build loop',
    "Edited A's prompt",
    'Turned A off',
    'Turned team_standards off for A',
  ]);
  const back = changes.reduce((d, c) => undo(BASE, d, c), draft);
  expect(changesOf(BASE, back)).toEqual([]);
  expect(back.build!.map((m) => m.agent.name)).toEqual(['builder', 'a', 'b', 'c']);
});

it('keeps the worker first and each group together, and names a new one for the file', () => {
  const build = BASE.build!;
  expect(grouped([build[3]!, build[1]!, build[0]!]).map((m) => m.role)).toEqual([
    'work',
    'check',
    'advise',
  ]);
  expect(nameOf('Cost & risk checker!')).toBe('cost_risk_checker');
  expect(nameOf('2nd opinion')).toBe('agent_2nd_opinion');
});

it('asks for every change in the ticket, with the full new prompts', () => {
  const draft: Loops = {
    ...BASE,
    build: [
      ...move(BASE.build!, 'b', 1),
      { ...member('x', 'check', false), agent: agent('x', '```\ncode\n```') },
    ],
    review: [{ ...member('reviewer', 'work'), agent: agent('reviewer', 'Review it.') }],
  };
  const t = ticketOf(changesOf(BASE, draft), draft, 'abcdef0123456789');
  expect(t.title).toBe('Change the pipeline: 3 changes in the build and review loops');
  expect(t.description).toContain('config `abcdef012345`');
  expect(t.description).toContain(
    "list it in the station's `checks`, and in its `off`, so the checks read `b`, `a`, `x`.",
  );
  expect(t.description).not.toContain('out of its `off`');
  expect(t.description).toContain('List the checks as `b`, `a`, `x` and the advisors as `c`.');
  expect(t.description).toContain('````text\n```\ncode\n```\n````');
  expect(t.description).toContain('## The review station');
  expect(t.dod.split('\n')).toHaveLength(3);
});

it('names only the lists a loop has when its order changes', () => {
  const draft: Loops = {
    ...BASE,
    build: move(BASE.build!, 'b', 1).filter((m) => m.role !== 'advise'),
  };
  const changes = changesOf(BASE, draft).filter((c) => c.kind === 'order');
  expect(ticketOf(changes, draft, 'x').description).toContain('- List the checks as `b`, `a`.');
});

it('turns an agent dropped among the other kind into that kind, and undoes it', () => {
  const build = BASE.build!;
  // The advisor `c` dropped before `a`: among the checks, so a check.
  expect(roleAt(build, 'c', 1, 'advise')).toBe('check');
  // The check `a` dropped after `c`: among the advisors, so an advisor.
  expect(roleAt(build, 'a', 3, 'check')).toBe('advise');
  // Between the last check and the first advisor, it keeps its kind.
  expect(roleAt(build, 'c', 3, 'advise')).toBe('advise');

  const draft: Loops = {
    ...BASE,
    build: move(build, 'c', 1).map((m) => (m.agent.name === 'c' ? { ...m, role: 'check' } : m)),
  };
  const changes = changesOf(BASE, draft);
  expect(changes.map((c) => c.text)).toEqual(['New order in the build loop', 'Made C a check']);
  const t = ticketOf(changes, draft, 'x').description;
  expect(t).toContain("Move `c` from the station's `advisors` to its `checks`");
  expect(t).toContain('List the checks as `c`, `a`, `b`.');
  const back = changes.reduce((d, c) => undo(BASE, d, c), draft);
  expect(changesOf(BASE, back)).toEqual([]);
});

it("undoes a removal without undoing the loop's new order", () => {
  const moved: Member[] = move(BASE.build!, 'b', 1); // builder, b, a, c
  const draft: Loops = { ...BASE, build: moved.filter((m) => m.agent.name !== 'c') };
  const removal = changesOf(BASE, draft).find((c) => c.kind === 'remove')!;
  const back: Loops = undo(BASE, draft, removal);
  expect(back.build!.map((m) => m.agent.name)).toEqual(['builder', 'b', 'a', 'c']);
  expect(changesOf(BASE, back).map((c) => c.kind)).toEqual(['order']);
  expect(ticketOf([removal], draft, 'abc').description).toContain(
    'Take `c` out of the station, and out of its `off` if it is listed there.',
  );
});
