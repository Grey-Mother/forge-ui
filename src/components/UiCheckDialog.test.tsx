import { ToastProbe, listedTicket, screenshot, signedIn, toastText, writes } from '../test/helpers';
import { render, screen, waitFor, within, type RenderResult } from '@testing-library/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { ArtifactSummary, Gate, RunSummary } from '../api/types';
import { GateDialog, type Decided } from './GateDialog';

describe('Check the UI', () => {
  const SENT_BACK: string = 'The title is cut off.';
  const ALERT: string = 'alert';
  let onClose: ReturnType<typeof vi.fn<() => void>>;
  let artifacts: ArtifactSummary[];
  let ticket: Decided;
  let user: UserEvent;
  let gateId: string;
  let refuse: (() => Promise<Response>) | undefined;

  const build = (created: string): RunSummary => ({
    id: crypto.randomUUID(),
    station: 'build',
    status: 'succeeded',
    attempt: 1,
    created,
  });

  const mobile = (created: string): ArtifactSummary =>
    screenshot('after', { image: { stage: 'after', screen: 'Board', size: 'mobile' }, created });

  const isWrite = (init?: RequestInit): boolean => !!init?.method;
  const answer = (_: string, init?: RequestInit): Promise<Response> => {
    if (isWrite(init) && refuse) return refuse();
    const content: string = 'data:image/png;base64,iVBORw0KGgo=';
    const body: string = JSON.stringify({ type: 'image', content });
    const response: Promise<Response> = Promise.resolve(new Response(body));

    return response;
  };

  const show = (over: Partial<Decided> = {}): RenderResult => {
    const client: QueryClient = signedIn();
    const shown: RenderResult = render(
      <QueryClientProvider client={client}>
        <ToastProbe />
        <GateDialog ticket={{ ...ticket, ...over }} onClose={onClose} />
      </QueryClientProvider>,
    );

    return shown;
  };

  const box = (name: string): HTMLElement => screen.getByRole('textbox', { name });
  const desktop = (): HTMLElement => box('Comment on Board, desktop');
  const general = (): HTMLElement => box('Anything else missing or wrong?');
  const press = (name: string): Promise<void> => user.click(screen.getByRole('button', { name }));
  const secondRound = (comment: string): Gate => ({
    id: crypto.randomUUID(),
    kind: 'ui_check',
    status: 'changes_requested',
    created: '2026-12-08T10:40:00.000Z',
    decided: '2026-12-08T10:50:00.000Z',
    comment,
  });

  beforeEach(() => {
    gateId = crypto.randomUUID();
    refuse = undefined;
    onClose = vi.fn<() => void>();
    user = userEvent.setup();
    artifacts = [
      screenshot('before', { created: '2026-12-08T10:30:00.000Z' }),
      screenshot('after', { created: '2026-12-08T10:30:00.000Z' }),
      mobile('2026-12-08T10:30:00.000Z'),
    ];
    ticket = {
      ...listedTicket({ key: 'GM-7', title: 'Rate limit the API', status: 'waiting' }),
      gate: { id: gateId, kind: 'ui_check', created: '2026-12-08T12:00:00.000Z' },
      pull_requests: [
        { repository: 'example/web', number: 7, url: 'https://github.com/example/web/pull/7' },
      ],
      runs: [build('2026-12-08T10:00:00.000Z')],
      gates: [],
      artifacts,
    };
    vi.stubGlobal('fetch', vi.fn(answer));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('has a box per pair and one for the rest, with the pull requests', () => {
    show();
    expect(screen.getByRole('dialog', { name: 'Check the UI · GM-7' })).toBeInTheDocument();
    const names: (string | null | undefined)[] = screen
      .getAllByRole('textbox')
      .map((field) => field.closest('label')?.textContent);
    expect(names).toEqual([
      'Comment on Board, desktop',
      'Comment on Board, mobile',
      'Anything else missing or wrong?',
    ]);
    expect(screen.getByRole('link', { name: /example\/web/ })).toHaveAttribute(
      'href',
      'https://github.com/example/web/pull/7',
    );
  });

  it('has no box under an earlier build', async () => {
    const runs: RunSummary[] = [
      build('2026-12-08T10:00:00.000Z'),
      build('2026-12-08T11:00:00.000Z'),
    ];
    show({ runs, artifacts: [...artifacts, mobile('2026-12-08T11:30:00.000Z')] });
    await user.click(screen.getByText('Earlier builds'));
    await screen.findByRole('region', { name: 'Build #1' });
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
  });

  it('approves on one press when nothing is typed', async () => {
    show();
    await press('Approve');
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(writes()).toEqual([
      { url: `/api/v1/gates/${gateId}`, method: 'PATCH', body: { status: 'approved' } },
    ]);
    expect(toastText()).toBe('GM-7: UI approved, review starts.');
  });

  it('sends every comment under the name of its screenshot', async () => {
    show();
    await user.type(desktop(), SENT_BACK);
    await user.type(general(), 'Use the new icon.');
    await press('Request changes');
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    const comment: string = `### Board, desktop\n${SENT_BACK}\n\n### Anything else\nUse the new icon.`;
    expect(writes()).toEqual([
      {
        url: `/api/v1/gates/${gateId}`,
        method: 'PATCH',
        body: { status: 'changes_requested', comment },
      },
    ]);
  });

  it('sends no request for changes with only spaces, and says why', async () => {
    show();
    await user.type(desktop(), '   ');
    await press('Request changes');
    expect(screen.getByRole(ALERT)).toHaveTextContent('Write at least one comment.');
    expect(desktop()).toHaveFocus();
    expect(writes()).toEqual([]);
  });

  it.each([{ button: 'Approve' }, { button: 'Request changes' }, { button: 'Reject' }])(
    'sends nothing over 10,000 characters on $button, and says why',
    async ({ button }) => {
      show();
      await user.click(general());
      await user.paste('a'.repeat(10_000));
      await press(button);
      expect(screen.getByRole(ALERT)).toHaveTextContent(
        'Your comments can be at most 10,000 characters together.',
      );
      expect(writes()).toEqual([]);
    },
  );

  it('sends exactly 10,000 characters, and not one more', async () => {
    const heading: string = '### Anything else\n';
    const longest: string = 'a'.repeat(10_000 - heading.length);
    show();
    await user.click(general());
    await user.paste(`${longest}a`);
    await press('Request changes');
    expect(writes()).toEqual([]);
    await user.clear(general());
    await user.paste(longest);
    await press('Request changes');
    await waitFor(() =>
      expect(writes()).toMatchObject([{ body: { comment: `${heading}${longest}` } }]),
    );
  });

  it('asks twice before it approves with comments typed, and saves them', async () => {
    show();
    await user.type(general(), 'Nice.');
    await press('Approve');
    expect(screen.getByRole(ALERT)).toHaveTextContent(
      'Your comments are not sent to the build agent when you approve.',
    );
    expect(writes()).toEqual([]);
    await press('Yes, approve');
    await waitFor(() =>
      expect(writes()).toMatchObject([
        { body: { status: 'approved', comment: '### Anything else\nNice.' } },
      ]),
    );
  });

  it('asks twice before it rejects, and again once a comment changed', async () => {
    show();
    await press('Reject');
    expect(screen.getByRole(ALERT)).toHaveTextContent(
      'This cancels the ticket and closes its unmerged pull requests.',
    );
    await user.type(general(), 'No.');
    await press('Reject');
    expect(writes()).toEqual([]);
    await press('Yes, reject');
    await waitFor(() =>
      expect(writes()).toMatchObject([
        { body: { status: 'rejected', comment: '### Anything else\nNo.' } },
      ]),
    );
  });

  it('answers no question by the second press of a double-click', async () => {
    show();
    await user.dblClick(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByRole('button', { name: 'Yes, reject' })).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it.each([{ status: 500 }, { status: 409 }, { status: 401 }, { status: 0 }])(
    'keeps every comment after an answer of $status, and once opened again',
    async ({ status }) => {
      refuse = () =>
        status
          ? Promise.resolve(new Response(JSON.stringify({ description: 'No' }), { status }))
          : Promise.reject(new TypeError('Failed to fetch'));
      const { unmount }: RenderResult = show();
      await user.type(desktop(), SENT_BACK);
      await user.type(general(), 'Use the new icon.');
      await press('Request changes');
      await waitFor(() => expect(screen.getByRole(ALERT)).not.toBeEmptyDOMElement());
      expect(onClose).not.toHaveBeenCalled();
      expect(desktop()).toHaveValue(SENT_BACK);

      unmount();
      show();
      expect(desktop()).toHaveValue(SENT_BACK);
      expect(general()).toHaveValue('Use the new icon.');
    },
  );

  it('drops the comments once they are sent', async () => {
    const { unmount }: RenderResult = show();
    await user.type(desktop(), SENT_BACK);
    await press('Request changes');
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    unmount();
    show();
    expect(desktop()).toHaveValue('');
  });

  it('shows what was asked for last time beside its screen, also one that is gone', () => {
    const comment: string = `### Board, desktop\n${SENT_BACK}\n\n### Insights, phone\nToo wide.\n\n### Anything else\nNew icon.`;
    const shots: ArtifactSummary[] = artifacts.map((shot) => ({
      ...shot,
      created: '2026-12-08T11:30:00.000Z',
    }));
    show({ gates: [secondRound(comment)], artifacts: shots });
    const [pair] = screen.getAllByRole('figure');
    expect(within(pair!).getByText('Asked for last time')).toBeInTheDocument();
    expect(within(pair!).getByText(SENT_BACK)).toBeInTheDocument();
    expect(desktop()).toHaveValue('');
    const gone: HTMLElement = screen.getByRole('region', {
      name: 'Asked for last time, on screens not shown now',
    });
    expect(gone).toHaveTextContent('Insights, phoneToo wide.');
    expect(gone).not.toHaveTextContent(SENT_BACK);
    expect(screen.getByText('New icon.')).toBeInTheDocument();
    expect(screen.queryByText(/saved no new screenshots/)).toBeNull();
  });

  it('says when the last build saved no new screenshots', () => {
    show({ gates: [secondRound(SENT_BACK)] });
    expect(
      screen.getByText('The last build saved no new screenshots. These are from an earlier build.'),
    ).toBeInTheDocument();
  });
});
