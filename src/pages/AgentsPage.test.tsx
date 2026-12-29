import { ToastProbe, olderForge, signedIn, toastText, writes, type Answer } from '../test/helpers';
import type { ModelList, Pipeline, PipelineAgent, Role, SaveAgentSettings } from '../api/types';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { Component as AgentsPage, roundsOf } from './AgentsPage';
import { membersOf } from '../lib/agentsDraft';
import { MemoryRouter } from 'react-router';
import { Suspense } from 'react';

const agent = (name: string, title: string, over: Partial<PipelineAgent> = {}): PipelineAgent => ({
  name,
  title,
  description: `What ${title} does`,
  system_prompt: `# ${title}\n\nThe prompt of ${title}.`,
  skills: [],
  ...over,
});

const PIPELINE: Pipeline = {
  config: 'c0ffee0123456789',
  stations: [
    {
      key: 'plan',
      max_rounds: 2,
      work: agent('planner', 'Plan agent', { model: 'claude-opus-5-5' }),
      checks: [
        agent('dod', 'DoD checker', { enabled: true }),
        agent('style', 'Style checker', {
          enabled: false,
          skills: [{ name: 'team_standards', description: 'How we write code', content: '' }],
        }),
      ],
      advisors: [agent('cost', 'Cost estimator', { enabled: true })],
    },
    { key: 'build', max_rounds: 1, work: agent('builder', 'Build agent') },
  ],
  gates: [{ name: 'plan_approval', title: 'Approve plan', after: 'plan' }],
};

afterEach(() => vi.unstubAllGlobals());

function renderPage(
  role: Role = 'member',
  client: QueryClient = signedIn(role),
  answer: Answer = olderForge,
) {
  const fetch = vi.fn((url: string, init?: RequestInit) =>
    Promise.resolve(
      answer(url, init) ??
        new Response(
          JSON.stringify(
            init?.method === 'POST'
              ? { id: 't1', key: 'GM-002', status: 'ready', station: 'intake' }
              : url.endsWith('/v1/pipeline')
                ? PIPELINE
                : { data: [], metadata: { total: 0 } },
          ),
        ),
    ),
  );
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Suspense fallback="loading">
          <AgentsPage />
        </Suspense>
        <ToastProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetch;
}

// First: later visits have the pipeline, and no hold.
it('shows its skeleton on the first load, then the page', async () => {
  renderPage();
  expect(document.querySelector('.orbit-sk')).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Loops' })).not.toBeInTheDocument();
  expect(await screen.findByRole('navigation', { name: 'Loops' })).toBeVisible();
  await waitFor(() => expect(document.querySelector('.orbit-sk')).not.toBeInTheDocument());
});

it("draws each loop, the gates between them, and a loop's agents round its ring", async () => {
  const user = userEvent.setup();
  renderPage();
  const loops = within(await screen.findByRole('navigation', { name: 'Loops' }));
  expect(loops.getByRole('button', { name: /Plan loop.*3 agents/, pressed: true })).toBeVisible();
  expect(loops.getByText('Approve plan')).toBeVisible();

  // The worker first, then the checks (one of them off), then the advisor.
  expect(screen.getByRole('button', { name: '1. Plan agent, does the work' })).toBeVisible();
  expect(screen.getByRole('button', { name: /^3\. Style checker, .*, off$/ })).toBeVisible();
  expect(
    screen.getByRole('button', { name: '4. Cost estimator, advises, never blocks' }),
  ).toBeVisible();
  expect(screen.getByText('3 agents · up to 2 rounds')).toBeVisible();

  await user.click(loops.getByRole('button', { name: /Build loop/ }));
  expect(screen.getByRole('button', { name: '1. Build agent, does the work' })).toBeVisible();
  expect(screen.queryByText('Plan agent')).not.toBeInTheDocument();
});

it("opens a picked agent's prompt, and Escape closes the sheet, then the agent", async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: /^1\. Plan agent/ }));
  const worker = screen.getByRole('switch', { name: 'Run Plan agent' });
  expect(worker).toBeChecked();
  expect(worker).toBeDisabled();
  await user.click(screen.getByRole('button', { name: /^3\. Style checker/ }));
  const card = within(screen.getByRole('complementary', { name: 'Agent' }));
  expect(card.getByRole('heading', { level: 2, name: 'Style checker' })).toBeVisible();
  expect(card.getByRole('switch', { name: 'Run Style checker' })).not.toBeChecked();
  expect(card.getByText('Checker')).toBeVisible();

  await user.click(card.getByRole('button', { name: 'Open ↗' }));
  const sheet = within(screen.getByRole('dialog'));
  expect(sheet.getByText('The prompt of Style checker.')).toBeVisible();
  expect(sheet.getByText('8 words · 3 lines')).toBeVisible();

  await user.click(sheet.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(screen.getByText('Pick an agent to see it')).toBeVisible();
});

it('heads the prompt with its name and "Open ↗", outside the text that scrolls', async () => {
  const user: UserEvent = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: /^1\. Plan agent/ }));
  const card = within(screen.getByRole('complementary', { name: 'Agent' }));
  expect(card.getByText('System prompt')).toBeVisible();

  const text: HTMLElement = card.getByText('The prompt of Plan agent.');
  const scroller: HTMLElement = text.closest<HTMLElement>('.overflow-y-auto')!;
  expect(scroller).toBeInTheDocument();
  expect(scroller).not.toContainElement(card.getByText('System prompt'));
  expect(scroller).not.toContainElement(card.getByRole('button', { name: 'Open ↗' }));
});

it('keeps changes in a draft, undoes one, and sends the rest as one R3 ticket', async () => {
  const user = userEvent.setup();
  const fetch = renderPage();
  await user.click(await screen.findByRole('button', { name: /^3\. Style checker/ }));
  const card = within(screen.getByRole('complementary', { name: 'Agent' }));
  await user.click(card.getByRole('switch', { name: 'Run Style checker' }));
  expect(card.getByRole('switch', { name: 'Run Style checker' })).toBeChecked();
  await user.click(card.getByRole('button', { name: 'team_standards' }));
  await user.click(card.getByRole('button', { name: 'Open ↗' }));
  await user.click(screen.getByRole('tab', { name: 'Edit' }));
  await user.type(
    screen.getByRole('textbox', { name: "Style checker's system prompt" }),
    ' Be brief.',
  );
  expect(screen.getByText('Edited · in your draft, not live yet')).toBeVisible();
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  expect(card.getByRole('button', { name: 'Edited · Open ↗' })).toBeVisible();

  const draft = within(screen.getByRole('region', { name: 'Draft' }));
  await user.click(draft.getByRole('button', { name: /3 unsaved changes/ }));
  await user.click(
    draft.getByRole('button', { name: 'Undo: Turned team_standards off for Style checker' }),
  );
  expect(draft.getByText('2 unsaved changes')).toBeVisible();
  expect(screen.getByRole('navigation', { name: 'Loops' })).toHaveTextContent('4 agents · edited');

  await user.click(draft.getByRole('button', { name: 'Send for review' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Send the draft for review' }));
  expect(dialog.getByLabelText('Title')).toHaveValue(
    'Change the pipeline: 2 changes in the plan loop',
  );
  expect(dialog.getByLabelText('Risk')).toHaveValue('R3');
  await user.click(dialog.getByRole('button', { name: 'Save to backlog' }));

  const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST');
  const body = JSON.parse(String(post?.[1]?.body));
  expect(body).toMatchObject({
    risk: { level: 'R3' },
    type: 'chore',
    status: 'ready',
    tags: ['pipeline'],
  });
  expect(body.description).toContain("Switch `style` on: take it out of the station's `off`.");
  expect(body.description).toContain('The prompt of Style checker. Be brief.');
  expect(screen.queryByRole('region', { name: 'Draft' })).not.toBeInTheDocument();
});

describe('when forge has several organizations', () => {
  const ORGANIZATIONS = [
    { login: 'acme', name: 'Acme', default: true },
    { login: 'acme-labs', name: 'acme-labs', default: false },
  ];

  /** The page on a forge with `organizations`, its draft sent for review; returns its POSTs. */
  async function sendDraft(user: ReturnType<typeof userEvent.setup>, organizations: unknown[]) {
    const fetch = renderPage();
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation((url, init) =>
      url.endsWith('/v1/organizations')
        ? Promise.resolve(new Response(JSON.stringify({ data: organizations })))
        : answer(url, init),
    );

    await user.click(await screen.findByRole('button', { name: /^3\. Style checker/ }));
    await user.click(screen.getByRole('switch', { name: 'Run Style checker' }));
    await user.click(screen.getByRole('button', { name: 'Send for review' }));
    const posts = (): typeof fetch.mock.calls =>
      fetch.mock.calls.filter(([, init]) => init?.method === 'POST');

    return posts;
  }

  it.each([
    { name: "forge's default", pick: undefined, organization: 'acme' },
    { name: 'the one picked instead', pick: 'acme-labs', organization: 'acme-labs' },
  ])('sends the draft for $name', async ({ pick, organization }) => {
    const user = userEvent.setup();
    const posts = await sendDraft(user, ORGANIZATIONS);
    const picker = await screen.findByRole('combobox', { name: /GitHub organization/ });
    expect(picker).toHaveValue('acme');
    expect(
      within(picker)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Acme (default)', 'acme-labs']);

    if (pick) await user.selectOptions(picker, pick);
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    expect(JSON.parse(String(posts()[0]?.[1]?.body))).toMatchObject({ organization });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(localStorage.getItem('forge-ui:organization')).toBeNull();
  });

  it('asks which organization the draft is for when forge names no default', async () => {
    const user = userEvent.setup();
    const undefaulted: typeof ORGANIZATIONS = ORGANIZATIONS.map((o) => ({ ...o, default: false }));
    const posts = await sendDraft(user, undefaulted);
    const picker = await screen.findByRole('combobox', { name: /GitHub organization/ });
    expect(picker).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    expect(picker).toHaveAccessibleDescription('Choose the organization.');
    expect(picker).toHaveFocus();
    expect(posts()).toHaveLength(0);
    await user.selectOptions(picker, 'acme-labs');
    expect(picker).not.toHaveAttribute('aria-invalid');
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    expect(JSON.parse(String(posts()[0]?.[1]?.body))).toMatchObject({ organization: 'acme-labs' });
  });
});

it('lets a viewer draft changes, but not send them', async () => {
  const user = userEvent.setup();
  renderPage('viewer');
  await user.click(await screen.findByRole('button', { name: /^3\. Style checker/ }));
  const card = within(screen.getByRole('complementary', { name: 'Agent' }));
  await user.click(card.getByRole('switch', { name: 'Run Style checker' }));
  const draft = within(screen.getByRole('region', { name: 'Draft' }));
  expect(draft.getByText('1 unsaved change')).toBeVisible();
  expect(draft.queryByRole('button', { name: 'Send for review' })).not.toBeInTheDocument();
});

it('adds a new agent from the ring, and removes one', async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: 'Add an agent to the plan loop' }));
  const form = within(screen.getByRole('complementary', { name: 'Agent' }));
  await user.click(form.getByRole('button', { name: 'Add to the draft' }));
  expect(form.getByRole('alert')).toHaveTextContent('Give it a name, what it does and a prompt.');
  await user.type(form.getByLabelText('Name'), 'Style');
  await user.type(form.getByLabelText('What it does'), 'Checks again');
  await user.type(form.getByLabelText('Prompt'), 'Look.');
  await user.click(form.getByRole('button', { name: 'Add to the draft' }));
  expect(form.getByRole('alert')).toHaveTextContent('already has an agent named style');
  await user.clear(form.getByLabelText('Name'));
  await user.type(form.getByLabelText('Name'), 'Security checker');
  await user.click(form.getByRole('button', { name: 'Add to the draft' }));

  // A new agent stands last, where the + was.
  expect(
    screen.getByRole('button', { name: /^5\. Security checker, checks the work/ }),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: /^2\. DoD checker/ }));
  await user.click(screen.getByRole('button', { name: /^5\. Security checker/ }));
  // The arrows go from agent to agent, round the ring, and move none of them.
  const picked = (name: RegExp) => screen.getByRole('button', { name, pressed: true });
  document.documentElement.setAttribute('data-tabbed', '');
  await user.keyboard('{ArrowLeft}');
  expect(document.documentElement).not.toHaveAttribute('data-tabbed');
  expect(picked(/^4\. Cost estimator/)).toHaveFocus();
  await user.keyboard('{ArrowRight}{ArrowRight}');
  expect(picked(/^1\. /)).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(picked(/^2\. DoD checker/)).toHaveFocus();
  expect(screen.getByRole('button', { name: /^5\. Security checker/ })).toBeVisible();
  await user.keyboard('{Delete}');
  expect(screen.queryByRole('button', { name: /DoD checker/ })).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Draft' })).toHaveTextContent('2 unsaved changes');
});

it('names the rounds only when a check that is on can send the work back', () => {
  const [plan, build] = PIPELINE.stations;
  expect(roundsOf(membersOf(plan!), 2)).toBe('up to 2 rounds');
  expect(roundsOf(membersOf(build!), 1)).toBeUndefined();
  expect(
    roundsOf(membersOf({ ...build!, checks: [agent('a', 'A', { enabled: false })] }), 1),
  ).toBeUndefined();
  expect(roundsOf(membersOf({ ...build!, checks: [agent('a', 'A', { enabled: true })] }), 1)).toBe(
    'one round',
  );
});

it('adds with ⌘ Enter, closes the form with Escape, and removes from the card', async () => {
  const user = userEvent.setup();
  renderPage();
  const add = await screen.findByRole('button', { name: 'Add an agent to the plan loop' });
  await user.click(add);
  await user.keyboard('{Escape}');
  expect(screen.queryByLabelText('What it does')).not.toBeInTheDocument();

  await user.click(add);
  await user.type(screen.getByLabelText('Name'), 'Security checker');
  expect(screen.getByText('Tell Security checker what to look for…')).toBeVisible();
  await user.type(screen.getByLabelText('What it does'), 'Checks security');
  expect(screen.getByRole('radio', { name: 'Checker' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'Advisor' }));
  await user.type(screen.getByLabelText('Prompt'), 'Look.{Meta>}{Enter}{/Meta}');
  const added = { name: /^5\. Security checker, advises/ };
  expect(screen.getByRole('button', added)).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Remove Security checker' }));
  expect(screen.queryByRole('button', added)).not.toBeInTheDocument();
});

it("closes the picked agent's card on a click outside it, not inside it or on the draft", async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: /^3\. Style checker/ }));
  const heading = { level: 2, name: 'Style checker' };
  await user.click(screen.getByRole('switch', { name: 'Run Style checker' }));
  await user.click(screen.getByRole('button', { name: /1 unsaved change/ }));
  expect(screen.getByRole('heading', heading)).toBeVisible();

  await user.click(screen.getByText('Backlog'));
  expect(screen.queryByRole('heading', heading)).not.toBeInTheDocument();
});

it('discards the draft on one click', async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: /^3\. Style checker/ }));
  await user.click(screen.getByRole('switch', { name: 'Run Style checker' }));
  await user.click(screen.getByRole('button', { name: 'Discard' }));
  expect(screen.queryByRole('region', { name: 'Draft' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^3\. Style checker, .*, off$/ })).toBeVisible();
});

it("changes a role only in the agent's Edit tab, as one change, and back", async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: /^2\. DoD checker/ }));
  await user.click(screen.getByRole('button', { name: 'Open ↗' }));
  await user.click(screen.getByRole('tab', { name: 'Edit' }));
  expect(screen.getByRole('radio', { name: 'Checker' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'Advisor' }));
  expect(screen.getByRole('radio', { name: 'Advisor' })).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('button', { name: /^2\. DoD checker, advises/ })).toBeVisible();
  await user.click(screen.getByRole('button', { name: '1 unsaved change' }));
  expect(screen.getByText('Made DoD checker an advisor')).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Open ↗' }));
  await user.click(screen.getByRole('tab', { name: 'Edit' }));
  await user.click(screen.getByRole('radio', { name: 'Checker' }));
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('button', { name: /^2\. DoD checker, checks/ })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Draft' })).not.toBeInTheDocument();
});

it('shows the Slack channel of deploy, or that there is none', async () => {
  const work = agent('promoter', 'Deploy agent');
  const deploy = { key: 'deploy' as const, max_rounds: 1, work };
  PIPELINE.stations.push({ ...deploy, slack: { channel: 'deploys' } }, deploy);
  renderPage();
  expect(await screen.findByText('Posts to #deploys')).toBeInTheDocument();
  expect(screen.getByText('No Slack channel set')).toBeInTheDocument();
  PIPELINE.stations.splice(-2);
});

it('starts over on the new pipeline when forge rolls one out, and says so', async () => {
  const user: UserEvent = userEvent.setup();
  const client: QueryClient = signedIn('member');
  renderPage('member', client);
  await user.click(await screen.findByRole('button', { name: /^3\. Style checker/ }));
  await user.click(screen.getByRole('switch', { name: 'Run Style checker' }));
  expect(screen.getByRole('region', { name: 'Draft' })).toBeVisible();

  const [plan, build] = PIPELINE.stations;
  const rolledOut: Pipeline = {
    ...PIPELINE,
    config: 'decade0123456789',
    stations: [{ ...plan!, checks: [agent('dod', 'New DoD checker')] }, build!],
  };

  act(() => client.setQueryData(['pipeline'], rolledOut));
  expect(await screen.findByRole('button', { name: /^2\. New DoD checker/ })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Draft' })).not.toBeInTheDocument();
  expect(localStorage.getItem('forge-ui:agents-draft')).toBeNull();
  expect(toastText()).toBe(
    "Forge's pipeline changed, so this page started over. A draft made on the old one is gone.",
  );
});

describe('the model and effort of an agent', () => {
  const NOTE: string =
    'Live, not part of your draft. A change applies from the next run, for everyone.';

  const LIST: ModelList = {
    metadata: { source: 'gateway', available: true, fetched: '2026-12-28T10:00:00Z' },
    data: [
      { id: 'claude-opus-5-6', efforts: ['low', 'high', 'max'] },
      { id: 'claude-sonnet-5', efforts: ['low'] },
      { id: 'claude-haiku-5', efforts: [] },
    ],
  };

  const down = (data: ModelList['data'], fetched?: string): ModelList => ({
    metadata: { source: 'gateway', available: false, error: 'The gateway is down.', fetched },
    data,
  });

  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status });

  /** What admins saved, by agent, and what forge says of models and of a save it refuses. */
  let saved: Record<string, Pick<PipelineAgent, 'model' | 'effort'>>;
  let models: ModelList;
  let refusal: string | undefined;

  const resolved = (a: PipelineAgent): PipelineAgent => {
    const { model, effort } = saved[a.name] ?? {};
    const agentNow: PipelineAgent = {
      ...a,
      model: model ?? 'claude-opus-5-6',
      model_from: model ? 'agent' : 'default',
      ...(effort && { effort }),
      effort_from: effort ? 'agent' : 'default',
    };

    return agentNow;
  };

  const pipeline = (): Pipeline => ({
    ...PIPELINE,
    stations: PIPELINE.stations.map((s) => ({
      ...s,
      work: resolved(s.work),
      checks: s.checks?.map(resolved),
      advisors: s.advisors?.map(resolved),
    })),
  });

  const save = (name: string, { model, effort }: SaveAgentSettings): void => {
    const now: Pick<PipelineAgent, 'model' | 'effort'> = saved[name] ?? {};
    saved[name] = {
      model: model === undefined ? now.model : (model ?? undefined),
      effort: effort === undefined ? now.effort : (effort ?? undefined),
    };
  };

  const answerSave = (name: string, body: unknown): Response => {
    const settings: SaveAgentSettings = JSON.parse(String(body));
    if (!refusal) save(name, settings);
    const answer: Response = refusal
      ? json({ description: refusal }, 400)
      : json({ name, ...saved[name] });

    return answer;
  };

  const forge: Answer = (url, init) => {
    const name: string | undefined = /agents\/(\w+)\/settings$/.exec(url)?.[1];
    const reads: Record<string, unknown> = {
      '/api/v1/models': models,
      '/api/v1/pipeline': pipeline(),
    };

    const read: Response | undefined = reads[url] ? json(reads[url]) : undefined;
    const answer: Response | undefined = name ? answerSave(name, init?.body) : read;

    return answer;
  };

  const open = (role: Role = 'admin'): ReturnType<typeof renderPage> =>
    renderPage(role, signedIn(role), forge);

  const select = (name: 'Model' | 'Effort'): Promise<HTMLElement> =>
    screen.findByRole('combobox', { name });

  const labels = (list: HTMLElement): (string | null)[] =>
    within(list)
      .getAllByRole('option')
      .map((o) => o.textContent);

  const pick = async (user: UserEvent, name: RegExp): Promise<void> => {
    const button: HTMLElement = await screen.findByRole('button', { name });
    await user.click(button);
  };

  const expectDefaults = (model: HTMLElement, effort: HTMLElement): void => {
    expect(model).toHaveDisplayValue('Default (claude-opus-5-6)');
    expect(model).toHaveAccessibleDescription(NOTE);
    expect(labels(model)).toEqual([
      'Default (claude-opus-5-6)',
      'claude-opus-5-6',
      'claude-sonnet-5',
      'claude-haiku-5',
    ]);

    expect(effort).toHaveDisplayValue('Default');
    expect(effort).toHaveAccessibleDescription(NOTE);
    expect(labels(effort)).toEqual(['Default', 'low', 'high', 'max']);
  };

  beforeEach(() => {
    saved = {};
    models = LIST;
    refusal = undefined;
  });

  it.each([
    { role: 'worker', button: /^1\. Plan agent/, name: 'planner' },
    { role: 'check', button: /^2\. DoD checker/, name: 'dod' },
    { role: 'advisor', button: /^4\. Cost estimator/, name: 'cost' },
  ])('lets an admin choose both for a $role, apart from the draft', async ({ button, name }) => {
    const user: UserEvent = userEvent.setup();
    open();
    await pick(user, button);
    const model: HTMLElement = await select('Model');
    const effort: HTMLElement = await select('Effort');
    expectDefaults(model, effort);
    expect(screen.queryByText(/Forge can't fetch/)).not.toBeInTheDocument();

    await user.selectOptions(model, 'claude-sonnet-5');
    await waitFor(() => expect(labels(effort)).toEqual(['Default', 'low']));
    await user.selectOptions(effort, 'low');
    const url: string = `/api/v1/pipeline/agents/${name}/settings`;
    await waitFor(() =>
      expect(writes()).toEqual([
        { url, method: 'PUT', body: { model: 'claude-sonnet-5', effort: null } },
        { url, method: 'PUT', body: { effort: 'low' } },
      ]),
    );

    expect(model).toHaveDisplayValue('claude-sonnet-5');
    expect(effort).toHaveDisplayValue('low');
    expect(screen.queryByRole('region', { name: 'Draft' })).not.toBeInTheDocument();
    expect(localStorage.getItem('forge-ui:agents-draft')).toBeNull();
  });

  it('goes back to the default, and names it again', async () => {
    const user: UserEvent = userEvent.setup();
    saved = { planner: { model: 'claude-sonnet-5', effort: 'low' } };
    open();
    await pick(user, /^1\. Plan agent/);
    const model: HTMLElement = await select('Model');
    expect(labels(model)[0]).toBe('Default');
    await user.selectOptions(model, 'Default');
    await waitFor(() => expect(model).toHaveDisplayValue('Default (claude-opus-5-6)'));
    const effort: HTMLElement = await select('Effort');
    await user.selectOptions(effort, 'Default');
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map(({ body }) => body)).toEqual([{ model: null }, { effort: null }]);
    expect(effort).toHaveDisplayValue('Default');
  });

  it('drops an effort the new model does not support, and says so', async () => {
    const user: UserEvent = userEvent.setup();
    saved = { planner: { effort: 'max' } };
    open();
    await pick(user, /^1\. Plan agent/);
    const model: HTMLElement = await select('Model');
    await user.selectOptions(model, 'claude-haiku-5');
    await waitFor(() =>
      expect(toastText()).toBe(
        'Effort is back to the default: claude-haiku-5 does not support max.',
      ),
    );

    expect(writes()[0]?.body).toEqual({ model: 'claude-haiku-5', effort: null });
    const effort: HTMLElement = await select('Effort');
    expect(labels(effort)).toEqual(['Default']);
  });

  it("shows forge's refusal and goes back to the saved value", async () => {
    const user: UserEvent = userEvent.setup();
    refusal = 'claude-sonnet-5 is not served';
    saved = { planner: { model: 'claude-haiku-5' } };
    open();
    await pick(user, /^1\. Plan agent/);
    const model: HTMLElement = await select('Model');
    await user.selectOptions(model, 'claude-sonnet-5');
    await waitFor(() => expect(toastText()).toBe('claude-sonnet-5 is not served'));
    expect(model).toHaveDisplayValue('claude-haiku-5');
  });

  it('shows a saved choice after a reload, also over a draft that has the old model', async () => {
    const user: UserEvent = userEvent.setup();
    open();
    await pick(user, /^3\. Style checker/);
    await user.click(screen.getByRole('switch', { name: 'Run Style checker' }));
    const model: HTMLElement = await select('Model');
    await user.selectOptions(model, 'claude-sonnet-5');
    await waitFor(() => expect(saved.style?.model).toBe('claude-sonnet-5'));
    expect(localStorage.getItem('forge-ui:agents-draft')).not.toContain('claude-sonnet-5');

    cleanup();
    open();
    await pick(user, /^3\. Style checker/);
    const reloaded: HTMLElement = await select('Model');
    expect(reloaded).toHaveDisplayValue('claude-sonnet-5');
    expect(screen.getByRole('region', { name: 'Draft' })).toHaveTextContent('1 unsaved change');
  });

  it('shows a member the values and nothing to change them with', async () => {
    const user: UserEvent = userEvent.setup();
    saved = { planner: { effort: 'high' } };
    open('member');
    await pick(user, /^1\. Plan agent/);
    expect(await screen.findByText('claude-opus-5-6 (default)')).toBeVisible();
    expect(screen.getByText('high')).toBeVisible();
    expect(screen.getByText(NOTE)).toBeVisible();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('says why forge cannot fetch the list, whose last good one can still be chosen from', async () => {
    const user: UserEvent = userEvent.setup();
    const fetched: string = '2026-12-27T08:30:00Z';
    models = down(LIST.data, fetched);
    open();
    const banner: HTMLElement = await screen.findByText(/Forge can't fetch the list of models:/);
    expect(banner.parentElement).toHaveTextContent(
      "Forge can't fetch the list of models: The gateway is down. " +
        'Saved settings and runs keep working. ' +
        `You can still choose from the list of ${new Date(fetched).toLocaleString()}.`,
    );

    await pick(user, /^1\. Plan agent/);
    const model: HTMLElement = await select('Model');
    await user.selectOptions(model, 'claude-sonnet-5');
    await waitFor(() => expect(saved.planner?.model).toBe('claude-sonnet-5'));
  });

  it('shows a member the banner too, also when forge gives no reason', async () => {
    models = { metadata: { source: 'gateway', available: false }, data: [] };
    open('member');
    const banner: HTMLElement = await screen.findByText(/Forge can't fetch the list of models:/);
    expect(banner.parentElement).toHaveTextContent(
      'it gave no reason. Saved settings and runs keep working.',
    );
  });

  it('offers only the default and the current value when there never was a list', async () => {
    const user: UserEvent = userEvent.setup();
    saved = { planner: { model: 'claude-sonnet-5', effort: 'low' } };
    models = down([]);
    open();
    const banner: HTMLElement = await screen.findByText(/Forge can't fetch the list of models:/);
    expect(banner.parentElement).toHaveTextContent(
      "Forge can't fetch the list of models: The gateway is down. Saved settings and runs keep working. " +
        'Until it can, no other model can be chosen.',
    );

    await pick(user, /^1\. Plan agent/);
    const model: HTMLElement = await select('Model');
    expect(labels(model)).toEqual(['Default', 'claude-sonnet-5']);
    expect(model).toHaveDisplayValue('claude-sonnet-5');
    const effort: HTMLElement = await select('Effort');
    expect(labels(effort)).toEqual(['Default', 'low']);
  });

  it('works with the keyboard, whose keys in a select do not reach the ring', async () => {
    const user: UserEvent = userEvent.setup();
    open();
    await pick(user, /^2\. DoD checker/);
    const model: HTMLElement = await select('Model');
    const effort: HTMLElement = await select('Effort');
    screen.getByRole('switch', { name: 'Run DoD checker' }).focus();
    await user.tab();
    expect(model).toHaveFocus();
    await user.keyboard('{ArrowDown}{Escape}{Delete}{Backspace}');
    await user.tab();
    expect(effort).toHaveFocus();
    await user.keyboard('{ArrowRight}{Escape}{Delete}{Backspace}');
    expect(screen.getByRole('heading', { level: 2, name: 'DoD checker' })).toBeVisible();
    expect(effort).toHaveFocus();
    expect(screen.queryByRole('region', { name: 'Draft' })).not.toBeInTheDocument();
  });

  it('shows an older forge as before: the model, and nothing to choose', async () => {
    const user: UserEvent = userEvent.setup();
    const fetch: ReturnType<typeof renderPage> = renderPage('admin');
    await pick(user, /^1\. Plan agent/);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/models', expect.anything()));
    expect(screen.getByText('claude-opus-5-5')).toBeVisible();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    expect(screen.queryByText(/Forge can't fetch/)).not.toBeInTheDocument();
  });

  it('has nothing to choose for an agent that is only in the draft', async () => {
    const user: UserEvent = userEvent.setup();
    open();
    await pick(user, /^2\. DoD checker/);
    expect(await select('Model')).toBeVisible();
    await pick(user, /^Add an agent to the plan loop/);
    await user.type(screen.getByLabelText('Name'), 'Security checker');
    await user.type(screen.getByLabelText('What it does'), 'Checks security');
    await user.type(screen.getByLabelText('Prompt'), 'Look.');
    await user.click(screen.getByRole('button', { name: 'Add to the draft' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Security checker' })).toBeVisible();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});
