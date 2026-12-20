import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { Pipeline, PipelineAgent } from '../api/types';
import { membersOf } from '../lib/agentsDraft';
import { Component as AgentsPage, roundsOf } from './AgentsPage';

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

function renderPage() {
  const fetch = vi.fn((url: string, init?: RequestInit) =>
    Promise.resolve(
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
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Suspense fallback="loading">
          <AgentsPage />
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetch;
}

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
  await user.click(await screen.findByRole('button', { name: /^3\. Style checker/ }));
  const card = within(screen.getByRole('complementary', { name: 'Agent' }));
  expect(card.getByRole('heading', { level: 2, name: 'Style checker' })).toBeVisible();
  expect(card.getByRole('switch', { name: 'Run Style checker' })).not.toBeChecked();
  expect(card.getByText(/it checks the work, can send it back/)).toBeVisible();

  await user.click(card.getByRole('button', { name: 'Open ↗' }));
  const sheet = within(screen.getByRole('dialog'));
  expect(sheet.getByText('The prompt of Style checker.')).toBeVisible();
  expect(sheet.getByText('8 words · 3 lines')).toBeVisible();

  await user.click(sheet.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(screen.getByText('Pick an agent to see it')).toBeVisible();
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

it('adds a new agent from the ring, and removes one', async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: 'Add an agent to the plan loop' }));
  const form = within(screen.getByRole('complementary', { name: 'Agent' }));
  await user.click(form.getByRole('button', { name: 'Add to the draft' }));
  expect(form.getByRole('alert')).toHaveTextContent('Give it a title, what it does and a prompt.');
  await user.type(form.getByLabelText('Title'), 'Style');
  await user.type(form.getByLabelText('What it does'), 'Checks again');
  await user.type(form.getByLabelText('Prompt'), 'Look.');
  await user.click(form.getByRole('button', { name: 'Add to the draft' }));
  expect(form.getByRole('alert')).toHaveTextContent('already has an agent named style');
  await user.clear(form.getByLabelText('Title'));
  await user.type(form.getByLabelText('Title'), 'Security checker');
  await user.click(form.getByRole('button', { name: 'Add to the draft' }));

  // A new check stands after the other checks, before the advisor.
  expect(
    screen.getByRole('button', { name: /^4\. Security checker, checks the work/ }),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: /^2\. DoD checker/ }));
  await user.click(screen.getByRole('button', { name: /^4\. Security checker/ }));
  await user.keyboard('{ArrowRight}');
  // Past the advisor, the last check becomes an advisor; it never goes before the worker.
  expect(screen.getByRole('button', { name: /^5\. Security checker/ })).toBeVisible();
  await user.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}');
  expect(screen.getByRole('button', { name: /^2\. Security checker/ })).toBeVisible();
  await user.click(screen.getByRole('button', { name: /^3\. DoD checker/ }));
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
