import { expect, it } from 'vitest';
import type { PipelineAgent } from '../api/types';
import { changesOf, move, nameOf, ticketOf, undo, type Loops, type Member } from './agentsDraft';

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

it('names a new agent for the file', () => {
  expect(nameOf('Cost & risk checker!')).toBe('cost_risk_checker');
  expect(nameOf('2nd opinion')).toBe('agent_2nd_opinion');
});

it('asks for every change in the ticket, with the full new prompts', () => {
  const draft: Loops = {
    ...BASE,
    build: [
      ...move(BASE.build!, 'b', 1),
      {
        ...member('x', 'check', false),
        agent: agent('x', '```\ncode\n```'),
      },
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

it('lets a check and an advisor trade places: their roles stay, and the pipeline does not change', () => {
  const draft: Loops = { ...BASE, build: move(BASE.build!, 'c', 1) };
  expect(draft.build!.map((m) => `${m.agent.name} ${m.role}`)).toEqual([
    'builder work',
    'c advise',
    'a check',
    'b check',
  ]);
  expect(changesOf(BASE, draft)).toEqual([]);
});

it('counts a new role once, says the list it ends in, and undoes it in place', () => {
  const draft: Loops = {
    ...BASE,
    build: BASE.build!.map((m) => (m.agent.name === 'a' ? { ...m, role: 'advise' as const } : m)),
  };
  const changes = changesOf(BASE, draft);
  expect(changes.map((c) => c.text)).toEqual(['Made A an advisor']);
  const t = ticketOf(changes, draft, 'x').description;
  expect(t).toContain("Move `a` from the station's `checks` to its `advisors`");
  expect(t).toContain('so the advisors read `a`, `c`.');
  expect(undo(BASE, draft, changes[0]!)).toEqual(BASE);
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
