import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ArtifactSummary, OpenGate, PlanComment, Role, Ticket } from '../api/types';
import { planComment, signedIn, stubPlanComments, ToastProbe } from '../test/helpers';
import { toastText, writes, type ForgeComments, type Within } from '../test/helpers';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { Component as BoardPage } from './BoardPage';
import { within } from '@testing-library/react';
import { proposedTasks } from '../test/helpers';
import type { DecideGate } from '../api/types';
import { MemoryRouter } from 'react-router';

describe('the comments in the plan reader', () => {
  const AT: string = '2026-12-08T10:15:00.000Z';
  const JONAS: string = 'jonas@example.com';
  const TEXT: string = '# Goal\n\nRetry what failed.\n\n# Tests\n\nOne per wait.';
  const GATE: OpenGate = { id: 'g2', kind: 'plan_approval', created: AT };
  const PLAN: ArtifactSummary = {
    id: 'plan-1',
    type: 'plan',
    name: 'The plan',
    user_id: 'maya',
    created: AT,
    modified: AT,
  };

  const TICKET: Ticket = {
    id: 'GM-002',
    key: 'GM-002',
    title: 'Retry webhooks',
    description: 'What to build',
    type: 'triage',
    status: 'waiting',
    origin: 'ui',
    repositories: ['example/api'],
    tags: [],
    dod: ['Done'],
    pipeline: { id: 'p1', config: '9f2c1e7ab04d5c63', version: 1 },
    user_id: JONAS,
    station: 'plan',
    rank: 0,
    auto_approve: false,
    created: AT,
    modified: AT,
    gate: GATE,
    artifacts: [PLAN],
    gates: [],
    runs: [],
  };

  const DECIDE: string = '/api/v1/gates/g2';
  const COMMENTS: string = '/api/v1/tickets/GM-002/plan-comments';
  const rectOfRange: Range['getBoundingClientRect'] = Range.prototype.getBoundingClientRect;
  const rectsOfRange: Range['getClientRects'] = Range.prototype.getClientRects;
  let ticket: Ticket;
  let marks: Map<string, Range[]>;

  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status });

  const forgeAnswer = (url: string): unknown => {
    if (url.includes('/v1/tickets?'))
      return { metadata: { limit: 50, page: 1, total: 1 }, data: [ticket] };

    if (url.includes('/v1/artifacts/')) return { ...PLAN, content: TEXT };

    return ticket;
  };

  interface Shown {
    client: QueryClient;
    reader: Within;
    unmount: () => void;
  }

  interface Opened {
    forge: ForgeComments;
    reader: Within;
    user: UserEvent;
    poll: () => Promise<void>;
    unmount: () => void;
  }

  /** Opens the plan, whatever forge has said of its comments by then. */
  async function showPlan(role?: Role): Promise<Shown> {
    const client: QueryClient = signedIn(role);
    client.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/?ticket=GM-002&plan=1']}>
          <ToastProbe />
          <BoardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const reader: Within = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
    await reader.findByText('One per wait.', { selector: 'p' });

    return { client, reader, unmount };
  }

  /** Opens the plan of a ticket on which forge has `comments`. */
  async function openPlan(comments: PlanComment[] = [], role?: Role): Promise<Opened> {
    const forge: ForgeComments = stubPlanComments(...comments);
    const { client, reader, unmount }: Shown = await showPlan(role);
    await waitFor(() =>
      expect(reader.queryByRole('status', { name: 'Loading comments' })).toBeNull(),
    );

    const poll = (): Promise<void> =>
      act(() => client.invalidateQueries({ queryKey: ['tickets'] }));

    const user: UserEvent = userEvent.setup();

    return { forge, reader, user, poll, unmount };
  }

  /** Starts a comment on the last line of the plan. */
  async function write({ reader, user }: Opened, text: string): Promise<void> {
    fireEvent.pointerOver(reader.getByText('One per wait.', { selector: 'p' }));
    await user.click(reader.getByRole('button', { name: 'Comment on this part' }));
    if (text)
      await user.type(reader.getByRole('textbox', { name: 'Your comment on line 7' }), text);
  }

  const press = ({ reader, user }: Opened, name: string): Promise<void> =>
    user.click(reader.getByRole('button', { name }));

  const sent = (): string[] => writes().map(({ method, url }) => `${method} ${url}`);
  const marked = (): string[] => [...(marks.get('plan-comment') ?? [])].map(String);

  beforeEach(() => {
    ticket = TICKET;
    marks = new Map();
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    Element.prototype.scrollTo = vi.fn<() => void>();
    vi.stubGlobal('CSS', { highlights: marks });
    vi.stubGlobal(
      'Highlight',
      class extends Array<Range> {
        constructor(...ranges: Range[]) {
          super();
          this.push(...ranges);
        }
      },
    );

    vi.stubGlobal(
      'fetch',
      vi.fn((url: unknown) => Promise.resolve(json(forgeAnswer(String(url))))),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    Range.prototype.getBoundingClientRect = rectOfRange;
    Range.prototype.getClientRects = rectsOfRange;
  });

  it('saves one in forge, where it is still found when the plan opens again', async () => {
    const opened: Opened = await openPlan();
    await write(opened, 'Two');
    await press(opened, 'Done');
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          url: COMMENTS,
          method: 'POST',
          body: {
            artifact_id: 'plan-1',
            version: AT,
            start_line: 7,
            end_line: 7,
            quote: 'One per wait.',
            anchor: { from: 3, start: 0, until: 3, end: 13 },
            body: 'Two',
          },
        },
      ]),
    );

    opened.unmount();
    const again: Opened = await openPlan(opened.forge.comments);
    expect(again.reader.getByRole('button', { name: /maya.*Line 7.*Two/ })).toBeInTheDocument();
  });

  it("marks someone else's that a later read finds, which only its author can change", async () => {
    const opened: Opened = await openPlan();
    expect(marked()).toEqual([]);
    opened.forge.comments = [
      planComment({ user_id: JONAS, body: 'Why?', start_line: 3, end_line: 3, anchor: undefined }),
    ];

    await opened.poll();
    await opened.user.click(await opened.reader.findByRole('button', { name: /jonas.*Why\?/i }));
    expect([...(marks.get('plan-comment-open') ?? [])].map(String)).toEqual(['Retry what failed.']);
    expect(opened.reader.queryByRole('textbox', { name: /^Your comment/ })).toBeNull();
    expect(opened.reader.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  describe('opening one', () => {
    const rectOfElement: Element['getBoundingClientRect'] = Element.prototype.getBoundingClientRect;
    const LINE_HEIGHT: number = 100;

    beforeEach(() => {
      // NOTE: jsdom lays nothing out, so each part is as far down as its line.
      Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
        const line: number = Number(this.getAttribute('data-line') ?? 0);

        return new DOMRect(0, line * LINE_HEIGHT, 0, 0);
      };
    });

    afterEach(() => {
      Element.prototype.getBoundingClientRect = rectOfElement;
    });

    it('scrolls to its part when it has only lines', async () => {
      const { reader, user }: Opened = await openPlan([planComment({ anchor: undefined })]);
      await user.click(reader.getByRole('button', { name: /Line 7/ }));
      expect(vi.mocked(Element.prototype.scrollTo).mock.calls).toEqual([
        [expect.objectContaining({ top: 7 * LINE_HEIGHT - 14 })],
      ]);
    });

    it('does not scroll to one on an earlier version', async () => {
      const { reader, user }: Opened = await openPlan([
        planComment({ version: '2026-12-07T10:15:00.000Z' }),
      ]);

      await user.click(reader.getByRole('button', { name: /Earlier version, line 7/ }));
      expect(reader.getByRole('textbox', { name: /^Your comment/ })).toBeInTheDocument();
      expect(Element.prototype.scrollTo).not.toHaveBeenCalled();
    });
  });

  it('lists one on an earlier version apart, with its quote, and marks no words for it', async () => {
    const { reader }: Opened = await openPlan([
      planComment({ version: '2026-12-07T10:15:00.000Z' }),
    ]);

    const earlier: Within = within(reader.getByRole('region', { name: 'Earlier versions' }));
    expect(earlier.getByText('One per wait.')).toBeInTheDocument();
    expect(earlier.getByText('Earlier version, line 7')).toBeInTheDocument();
    expect(marked()).toEqual([]);
  });

  it('shows a viewer the comments, and nothing to change or decide', async () => {
    const { reader }: Opened = await openPlan([planComment({ sent: AT, gate_id: 'g1' })], 'viewer');
    expect(reader.getByText('Line 7 · Sent')).toBeInTheDocument();
    fireEvent.pointerOver(reader.getByText('One per wait.', { selector: 'p' }));
    expect(reader.queryByRole('button', { name: /^(Comment|Approve|Send)/ })).toBeNull();
  });

  it('changes and deletes my own', async () => {
    const mine: PlanComment = planComment({ id: 'c1' });
    const opened: Opened = await openPlan([mine]);
    const { reader, user }: Opened = opened;
    await user.click(reader.getByRole('button', { name: /Line 7/ }));
    const field: HTMLElement = reader.getByRole('textbox', { name: 'Your comment on line 7' });
    await user.type(field, ' at most');
    await press(opened, 'Done');
    await user.click(await reader.findByRole('button', { name: /Two at most/ }));
    await press(opened, 'Delete');
    expect(reader.getByRole('alert')).toHaveTextContent('Delete this comment?');
    fireEvent.click(reader.getByRole('button', { name: 'Yes, delete' }), { detail: 2 });
    expect(sent()).toEqual([`PATCH ${COMMENTS}/c1`]);
    await press(opened, 'Yes, delete');
    expect(await reader.findByText(/^Select words in the plan/)).toBeInTheDocument();
    expect(writes()).toEqual([
      { url: `${COMMENTS}/c1`, method: 'PATCH', body: { body: 'Two at most' } },
      { url: `${COMMENTS}/c1`, method: 'DELETE' },
    ]);
  });

  it('keeps my own, and what I typed in it, when I do not delete it after all', async () => {
    const opened: Opened = await openPlan([planComment()]);
    const { reader, user }: Opened = opened;
    await user.click(reader.getByRole('button', { name: /Line 7/ }));
    await user.type(reader.getByRole('textbox', { name: /^Your comment/ }), '!');
    await press(opened, 'Delete');
    await press(opened, 'Keep it');
    expect(reader.queryByRole('alert')).toBeNull();
    expect(reader.getByRole('textbox', { name: /^Your comment/ })).toHaveValue('Two!');
    expect(reader.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('lets go of a new one at once, as forge does not have it', async () => {
    const opened: Opened = await openPlan();
    await write(opened, 'Two');
    await press(opened, 'Delete');
    expect(opened.reader.queryByRole('textbox', { name: /^Your comment/ })).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('keeps what I type in one when I press its words in the plan', async () => {
    const opened: Opened = await openPlan([planComment({ id: 'c1' })]);
    const { reader, user }: Opened = opened;
    await user.click(reader.getByRole('button', { name: /Line 7/ }));
    await user.type(reader.getByRole('textbox', { name: /^Your comment/ }), ' more');
    // NOTE: jsdom lays nothing out, so the comment's words are put where the press is.
    Range.prototype.getClientRects = () => [new DOMRect(0, 0, 9, 9)] as unknown as DOMRectList;
    await act(async () => {
      fireEvent.click(reader.getByText('One per wait.', { selector: 'p' }));
    });

    expect(reader.getByRole('textbox', { name: /^Your comment/ })).toHaveValue('Two more');
    await user.type(reader.getByRole('textbox', { name: /^Your comment/ }), '?');
    await press(opened, 'Done');
    expect(await reader.findByRole('button', { name: /Two more\?/ })).toBeInTheDocument();
    expect(writes()).toEqual([
      { url: `${COMMENTS}/c1`, method: 'PATCH', body: { body: 'Two more?' } },
    ]);
  });

  it('keeps one that could not be deleted, and says why', async () => {
    const opened: Opened = await openPlan([planComment()]);
    opened.forge.refuse.DELETE = () => json({ description: 'It is sent' }, 409);
    await opened.user.click(opened.reader.getByRole('button', { name: /Line 7/ }));
    await press(opened, 'Delete');
    await press(opened, 'Yes, delete');
    await waitFor(() => expect(opened.reader.getByRole('alert')).toHaveTextContent('It is sent'));
    expect(opened.reader.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(opened.reader.getByRole('textbox', { name: /^Your comment/ })).toHaveValue('Two');
  });

  it('only lets go of an edit once its comment is sent', async () => {
    const mine: PlanComment = planComment();
    const opened: Opened = await openPlan([mine]);
    await opened.user.click(opened.reader.getByRole('button', { name: /Line 7/ }));
    await opened.user.type(opened.reader.getByRole('textbox', { name: /^Your comment/ }), '!');
    opened.forge.comments = [{ ...mine, sent: AT, gate_id: 'g1' }];
    await opened.poll();
    await opened.user.click(await opened.reader.findByRole('button', { name: 'Discard' }));
    expect(opened.reader.queryByRole('textbox', { name: /^Your comment/ })).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('stops asking whether to delete a comment that is sent meanwhile', async () => {
    const mine: PlanComment = planComment();
    const opened: Opened = await openPlan([mine]);
    await opened.user.click(opened.reader.getByRole('button', { name: /Line 7/ }));
    await press(opened, 'Delete');
    opened.forge.comments = [{ ...mine, sent: AT, gate_id: 'g1' }];
    await opened.poll();
    expect(await opened.reader.findByRole('button', { name: 'Discard' })).toBeInTheDocument();
    expect(opened.reader.queryByRole('alert')).toBeNull();
    expect(opened.reader.queryByRole('button', { name: 'Yes, delete' })).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('deletes without a complaint one that is gone already', async () => {
    const opened: Opened = await openPlan([planComment()]);
    opened.forge.refuse.DELETE = () => json({ description: 'No such comment' }, 404);
    await opened.user.click(opened.reader.getByRole('button', { name: /Line 7/ }));
    opened.forge.comments = [];
    await press(opened, 'Delete');
    await press(opened, 'Yes, delete');
    expect(await opened.reader.findByText(/^Select words in the plan/)).toBeInTheDocument();
  });

  it('shows that they are being read, and approves nothing until they are', async () => {
    const forge: ForgeComments = stubPlanComments();
    let answer: (response: Response) => void = () => undefined;
    forge.refuse.GET = () => new Promise<Response>((resolve) => (answer = resolve));
    const { reader }: Shown = await showPlan();
    expect(reader.getByRole('status', { name: 'Loading comments' })).toBeInTheDocument();
    expect(reader.getByRole('button', { name: 'Approve' })).toBeDisabled();
    act(() => answer(json({ metadata: { total: 0 }, data: [] })));
    expect(await reader.findByText(/^Select words in the plan/)).toBeInTheDocument();
    expect(reader.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it('keeps the note when they cannot be read, and says so until they can', async () => {
    const opened: Opened = await openPlan();
    const { reader, user, forge }: Opened = opened;
    const note: HTMLElement = reader.getByRole('textbox', { name: 'Comment on the whole plan' });
    await user.type(note, 'Shorter');
    forge.refuse.GET = () => json({ description: 'Forge is down' }, 400);
    await opened.poll();
    expect(await reader.findByText('Forge is down')).toBeInTheDocument();
    expect(note).toHaveValue('Shorter');
    await press(opened, 'Approve');
    expect(reader.getByText(/^The comments could not be read/)).toBeInTheDocument();
    expect(writes()).toEqual([]);
    forge.refuse = {};
    await press(opened, 'Try again');
    await waitFor(() => expect(reader.queryByText('Forge is down')).toBeNull());
  });

  it('sends the comments with no note as a decision without a comment', async () => {
    const opened: Opened = await openPlan([planComment({ user_id: JONAS })]);
    await press(opened, 'Send');
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: DECIDE, method: 'PATCH', body: { status: 'changes_requested' } },
      ]),
    );
  });

  it('saves a new one being typed before it sends, once for two quick presses', async () => {
    const opened: Opened = await openPlan();
    await write(opened, 'Two');
    const send: HTMLElement = opened.reader.getByRole('button', { name: 'Send' });
    // NOTE: forge answers only after both presses, so what the second one says is still on screen.
    let answer: (response: Response) => void = () => undefined;
    opened.forge.refuse.POST = () => new Promise<Response>((resolve) => (answer = resolve));
    await act(async () => {
      send.click();
      send.click();
      await Promise.resolve();
    });

    expect(toastText()).toBe('');
    act(() => answer(json(planComment({ user_id: JONAS, body: 'Two' }), 201)));
    await waitFor(() => expect(sent()).toEqual([`POST ${COMMENTS}`, `PATCH ${DECIDE}`]));
  });

  it('saves an edit being typed before it sends', async () => {
    const opened: Opened = await openPlan([planComment({ id: 'c1' })]);
    await opened.user.click(opened.reader.getByRole('button', { name: /Line 7/ }));
    await opened.user.type(opened.reader.getByRole('textbox', { name: /^Your comment/ }), '!');
    await press(opened, 'Send');
    await waitFor(() => expect(sent()).toEqual([`PATCH ${COMMENTS}/c1`, `PATCH ${DECIDE}`]));
  });

  it.each([
    {
      how: 'is refused',
      answer: () => json({ description: 'The plan has changed' }, 409),
      said: /The plan has changed/,
    },
    {
      how: 'gets no answer',
      answer: () => Promise.reject(new DOMException('Too late', 'TimeoutError')),
      said: /may|answer/i,
    },
  ])('does not send the plan back when the save $how', async ({ answer, said }) => {
    const opened: Opened = await openPlan();
    await write(opened, 'Two');
    opened.forge.refuse.POST = answer;
    await press(opened, 'Send');
    expect(await opened.reader.findByRole('alert')).toHaveTextContent(said);
    expect(opened.reader.getByRole('textbox', { name: /^Your comment/ })).toHaveValue('Two');
    expect(sent()).toEqual([`POST ${COMMENTS}`]);
    expect(toastText()).toBe(
      'GM-002: a comment could not be saved, so the plan was not sent back.',
    );
  });

  it('does not save a comment again when only the decision was refused', async () => {
    const opened: Opened = await openPlan();
    const rest: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((url, init) =>
      String(url) === DECIDE
        ? Promise.resolve(json({ description: 'Not now' }, 409))
        : rest(url, init),
    );

    await write(opened, 'Two');
    await press(opened, 'Send');
    expect(await opened.reader.findByRole('alert')).toHaveTextContent('Not now');
    await press(opened, 'Send');
    await waitFor(() =>
      expect(sent()).toEqual([`POST ${COMMENTS}`, `PATCH ${DECIDE}`, `PATCH ${DECIDE}`]),
    );
  });

  it('keeps an edit that forge refuses, and does not send the plan back', async () => {
    const opened: Opened = await openPlan([planComment({ id: 'c1' })]);
    await opened.user.click(opened.reader.getByRole('button', { name: /Line 7/ }));
    await opened.user.type(opened.reader.getByRole('textbox', { name: /^Your comment/ }), '!');
    opened.forge.refuse.PATCH = () => json({ description: 'It was sent' }, 409);
    await press(opened, 'Send');
    expect(await opened.reader.findByRole('alert')).toHaveTextContent('It was sent');
    expect(opened.reader.getByRole('textbox', { name: /^Your comment/ })).toHaveValue('Two!');
    expect(sent()).toEqual([`PATCH ${COMMENTS}/c1`]);
  });

  describe('leaving one that is being typed', () => {
    const other: PlanComment = planComment({
      body: 'Why?',
      start_line: 3,
      end_line: 3,
      anchor: undefined,
    });

    const fieldOn = ({ reader }: Opened, line: number): HTMLElement | null =>
      reader.queryByRole('textbox', { name: `Your comment on line ${line}` });

    it('saves it when another one opens', async () => {
      const opened: Opened = await openPlan([other]);
      await write(opened, 'Two');
      await opened.user.click(opened.reader.getByRole('button', { name: /Why\?/ }));
      await waitFor(() => expect(fieldOn(opened, 3)).toHaveValue('Why?'));
      expect(fieldOn(opened, 7)).toBeNull();
      expect(writes()).toEqual([
        { url: COMMENTS, method: 'POST', body: expect.objectContaining({ body: 'Two' }) },
      ]);
    });

    it('stays on it, with its text, when forge refuses it', async () => {
      const opened: Opened = await openPlan([other]);
      await write(opened, 'Two');
      opened.forge.refuse.POST = () => json({ description: 'The plan has changed' }, 409);
      await opened.user.click(opened.reader.getByRole('button', { name: /Why\?/ }));
      expect(await opened.reader.findByRole('alert')).toHaveTextContent('The plan has changed');
      expect(fieldOn(opened, 7)).toHaveValue('Two');
      expect(fieldOn(opened, 3)).toBeNull();
    });

    it('saves it at a press elsewhere in the plan', async () => {
      const opened: Opened = await openPlan();
      await write(opened, 'Two');
      fireEvent.click(opened.reader.getByText('Retry what failed.', { selector: 'p' }));
      expect(await opened.reader.findByRole('button', { name: /Line 7.*Two/ })).toBeInTheDocument();
      expect(sent()).toEqual([`POST ${COMMENTS}`]);
    });
  });

  it('sends nothing while an edit has no text', async () => {
    const opened: Opened = await openPlan([planComment()]);
    await opened.user.click(opened.reader.getByRole('button', { name: /Line 7/ }));
    await opened.user.clear(opened.reader.getByRole('textbox', { name: /^Your comment/ }));
    await press(opened, 'Send');
    expect(opened.reader.getByRole('alert')).toHaveTextContent('Write the comment or delete it.');
    expect(writes()).toEqual([]);
  });

  describe('on a plan with tasks', () => {
    const SPLIT: string = 'Approve and split';
    const AS_ONE: string = 'Build as one';
    const CHANGES: string = 'Request changes';
    const NOTE: string = 'Comment on the whole plan';
    const PRESSES: { label: string; sure: string; split: boolean }[] = [
      { label: SPLIT, sure: 'Yes, split', split: true },
      { label: AS_ONE, sure: 'Yes, build as one', split: false },
    ];

    const choicesOf = ({ reader }: Opened): (string | null)[] =>
      reader
        .getAllByRole('button', { name: /^(Approve|Build|Request|Send|Not yet|Yes)/ })
        .map(({ textContent }) => textContent);

    beforeEach(() => {
      ticket = { ...TICKET, proposed_parts: proposedTasks() };
    });

    it('lists the tasks in a box a keyboard can scroll, and offers the three choices', async () => {
      const opened: Opened = await openPlan();
      const box: HTMLElement = opened.reader.getByRole('region', { name: 'The tasks of the plan' });
      const rows: HTMLElement[] = within(box).getAllByRole('listitem');
      expect(box).toHaveAttribute('tabindex', '0');
      expect(rows.map(({ textContent }) => textContent)).toEqual([
        '1apiStore the retriesstarts now',
        '2webShow the retrieswaits for 1',
        '3api, webTurn it on for everyonestart by hand',
      ]);

      expect(choicesOf(opened)).toEqual([SPLIT, AS_ONE, CHANGES]);
      expect(opened.reader.getByRole('button', { name: SPLIT })).toHaveClass('tk-pri');
      expect(
        opened.reader.getByText('Split it into 3 tasks, or build it as one.'),
      ).toBeInTheDocument();
    });

    it.each(PRESSES)('sends $label, by keyboard alone', async ({ label, split }) => {
      const { reader, user }: Opened = await openPlan();
      act(() => reader.getByRole('button', { name: label }).focus());
      await user.keyboard('{Enter}');
      await waitFor(() =>
        expect(writes()).toEqual([
          { url: DECIDE, method: 'PATCH', body: { status: 'approved', split } },
        ]),
      );
    });

    it.each(PRESSES)(
      'asks twice for $label with a comment unsent, on the other side of the first press',
      async ({ label, sure, split }) => {
        const opened: Opened = await openPlan([planComment()]);
        const { reader }: Opened = opened;
        const first: HTMLElement = reader.getByRole('button', { name: label });
        await press(opened, label);
        expect(first).toHaveTextContent('Not yet');
        expect(first).toHaveFocus();
        expect(choicesOf(opened)).toHaveLength(2);
        await press(opened, 'Not yet');
        expect(choicesOf(opened)).toEqual([SPLIT, AS_ONE, CHANGES]);
        await press(opened, label);
        const yes: HTMLElement = reader.getByRole('button', { name: sure });
        expect(yes).toHaveClass('tk-pri');
        fireEvent.click(yes, { detail: 2 });
        expect(writes()).toEqual([]);
        await press(opened, sure);
        await waitFor(() =>
          expect(writes()).toEqual([
            { url: DECIDE, method: 'PATCH', body: { status: 'approved', split } },
          ]),
        );
      },
    );

    it('leads to the note on Request changes with nothing unsent, then sends it', async () => {
      const opened: Opened = await openPlan();
      const { reader, user }: Opened = opened;
      await press(opened, CHANGES);
      expect(reader.getByRole('textbox', { name: NOTE })).toHaveFocus();
      expect(
        reader.getByText('Write what should change, or comment on the plan.'),
      ).toBeInTheDocument();

      expect(writes()).toEqual([]);
      await user.keyboard('Shorter');
      expect(reader.getByRole('button', { name: CHANGES })).toHaveClass('tk-pri');
      await press(opened, CHANGES);
      const body: DecideGate = { status: 'changes_requested', comment: 'Shorter' };
      await waitFor(() => expect(writes()).toEqual([{ url: DECIDE, method: 'PATCH', body }]));
    });

    it('asks for changes with only a comment on a line', async () => {
      const opened: Opened = await openPlan([planComment()]);
      await press(opened, CHANGES);
      const body: DecideGate = { status: 'changes_requested' };
      await waitFor(() => expect(writes()).toEqual([{ url: DECIDE, method: 'PATCH', body }]));
    });

    it('keeps the plan when a comment cannot be saved', async () => {
      const opened: Opened = await openPlan();
      opened.forge.refuse.POST = () => json({ description: 'Forge is down' }, 500);
      await write(opened, 'Two');
      await press(opened, CHANGES);
      expect(await opened.reader.findByText('Forge is down')).toBeInTheDocument();
      expect(sent()).toEqual([`POST ${COMMENTS}`]);
    });

    it('forgets a press when a new plan comes to the gate', async () => {
      const opened: Opened = await openPlan([planComment()]);
      await press(opened, AS_ONE);
      ticket = { ...ticket, gate: { ...GATE, id: 'g3' } };
      await opened.poll();
      await waitFor(() => expect(choicesOf(opened)).toEqual([SPLIT, AS_ONE, CHANGES]));
      expect(writes()).toEqual([]);
    });

    it.each([
      {
        name: 'the reason of a 400',
        answer: () => Promise.resolve(json({ description: 'split is required' }, 400)),
        said: 'split is required',
      },
      {
        name: 'the reason of a 409',
        answer: () => Promise.resolve(json({ description: 'Already decided' }, 409)),
        said: 'Already decided',
      },
      {
        name: 'no split when forge gives no answer',
        answer: () => Promise.reject(new DOMException('Too late', 'TimeoutError')),
        said: 'Forge did not answer in 120 seconds. It may have gone through. Check before you try again.',
      },
    ])('says $name, and can be sent again', async ({ answer, said }) => {
      const opened: Opened = await openPlan();
      const rest: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation((url, init) =>
        init?.method === 'PATCH' ? answer() : rest(url, init),
      );

      await press(opened, SPLIT);
      expect(await opened.reader.findByRole('alert')).toHaveTextContent(said);
      expect(toastText()).toBe(`GM-002: ${said}`);
      expect(opened.reader.getByRole('button', { name: SPLIT })).toBeEnabled();
    });

    it('offers neither approval until the comments are read', async () => {
      const forge: ForgeComments = stubPlanComments();
      forge.refuse.GET = () => new Promise<Response>(() => undefined);
      const { reader }: Shown = await showPlan();
      expect(reader.getByRole('button', { name: SPLIT })).toBeDisabled();
      expect(reader.getByRole('button', { name: AS_ONE })).toBeDisabled();
    });

    it('is as before with an empty list of tasks', async () => {
      ticket = { ...TICKET, proposed_parts: [] };
      const opened: Opened = await openPlan();
      expect(opened.reader.queryByRole('list', { name: 'Tasks' })).toBeNull();
      expect(choicesOf(opened)).toEqual(['Approve']);
      await press(opened, 'Approve');
      const body: DecideGate = { status: 'approved' };
      await waitFor(() => expect(writes()).toEqual([{ url: DECIDE, method: 'PATCH', body }]));
    });
  });

  it("offers Approve beside Send with someone else's unsent, and asks twice", async () => {
    const opened: Opened = await openPlan([planComment({ user_id: JONAS })]);
    const { reader }: Opened = opened;
    const approve: HTMLElement = reader.getByRole('button', { name: 'Approve' });
    expect(reader.getByRole('button', { name: 'Send' })).toBeEnabled();
    fireEvent.click(approve, { detail: 2 });
    expect(approve).toHaveTextContent('Approve');
    await opened.user.click(approve);
    expect(reader.getByRole('alert')).toHaveTextContent('1 comment on this plan isn’t sent.');
    await press(opened, 'Not yet');
    expect(reader.queryByRole('alert')).toBeNull();
    expect(writes()).toEqual([]);
    await opened.user.click(reader.getByRole('button', { name: 'Approve' }));
    await press(opened, 'Yes, approve');
    await waitFor(() =>
      expect(writes()).toEqual([{ url: DECIDE, method: 'PATCH', body: { status: 'approved' } }]),
    );
  });

  it('does not count a press on Approve for a comment written after it', async () => {
    const opened: Opened = await openPlan([planComment({ user_id: JONAS })]);
    const { reader, forge }: Opened = opened;
    await press(opened, 'Approve');
    forge.comments = [];
    await opened.poll();
    await waitFor(() => expect(reader.queryByRole('button', { name: 'Yes, approve' })).toBeNull());
    forge.comments = [planComment({ user_id: JONAS, body: 'Later' })];
    await opened.poll();
    expect(await reader.findByRole('button', { name: 'Send' })).toBeEnabled();
    expect(reader.getByRole('button', { name: 'Approve' })).toBeEnabled();
    expect(writes()).toEqual([]);
  });

  it('approves in one press, with no Send, when nothing is unsent', async () => {
    const opened: Opened = await openPlan([planComment({ sent: AT })]);
    expect(opened.reader.queryByRole('button', { name: 'Send' })).toBeNull();
    await press(opened, 'Approve');
    await waitFor(() => expect(sent()).toEqual([`PATCH ${DECIDE}`]));
  });

  it.each([
    { what: 'a note', type: (o: Opened) => typeNote(o) },
    { what: 'a comment being typed', type: (o: Opened) => write(o, 'Two') },
  ])('offers both, and asks twice, with only $what', async ({ type }) => {
    const opened: Opened = await openPlan();
    await type(opened);
    expect(opened.reader.getByRole('button', { name: 'Send' })).toBeEnabled();
    await press(opened, 'Approve');
    expect(opened.reader.getByRole('button', { name: 'Yes, approve' })).toBeEnabled();
    expect(writes()).toEqual([]);
  });

  const typeNote = ({ reader, user }: Opened): Promise<void> =>
    user.type(reader.getByRole('textbox', { name: 'Comment on the whole plan' }), 'Shorter');

  it('warns in the open ticket too, and approves there on a second press', async () => {
    const opened: Opened = await openPlan([planComment()]);
    await opened.user.click(opened.reader.getByRole('button', { name: 'GM-002' }));
    const panel: Within = within(await screen.findByRole('complementary', { name: 'Open ticket' }));
    expect(panel.getByText('1 not sent')).toBeInTheDocument();
    expect(panel.getByText(/^1 comment on this plan isn’t sent/)).toBeInTheDocument();
    await opened.user.click(panel.getByRole('button', { name: 'Approve' }));
    expect(writes()).toEqual([]);
    await opened.user.click(panel.getByRole('button', { name: 'Yes, approve' }));
    await waitFor(() => expect(sent()).toEqual([`PATCH ${DECIDE}`]));
  });

  it('takes none on a plan that waits for nobody, and still shows what was said', async () => {
    ticket = { ...TICKET, status: 'in_progress', gate: undefined };
    const { reader }: Opened = await openPlan([planComment({ sent: AT })]);
    expect(reader.getByText('Line 7 · Sent')).toBeInTheDocument();
    fireEvent.pointerOver(reader.getByText('One per wait.', { selector: 'p' }));
    expect(reader.queryByRole('button', { name: 'Comment on this part' })).toBeNull();
  });
});
