import {
  createEvent,
  fireEvent,
  waitFor,
  render,
  screen,
  within,
  act,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { linkedTicket, listedTicket, signedIn } from '../test/helpers';
import type { LinkedTicket, Page, TicketSummary } from '../api/types';
import userEvent from '@testing-library/user-event';
import { WaitsForPicker } from './WaitsForPicker';
import { useState, type ReactNode } from 'react';

describe('WaitsForPicker', () => {
  const FULL: string = 'A ticket can wait for at most 20 others';
  let user: ReturnType<typeof userEvent.setup>;
  let onChange: Mock<(next: LinkedTicket[]) => void>;
  let onSubmit: Mock<() => void>;
  let tickets: TicketSummary[];

  const Form = ({ start, self }: { start: LinkedTicket[]; self?: string }): ReactNode => {
    const [picked, setPicked] = useState<LinkedTicket[]>(start);
    const change = (next: LinkedTicket[]): void => {
      onChange(next);
      setPicked(next);
    };

    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <WaitsForPicker picked={picked} onChange={change} self={self} />
        <button type="submit">Save</button>
      </form>
    );
  };

  const show = (start: LinkedTicket[] = [], self?: string): QueryClient => {
    const client: QueryClient = signedIn();
    client.setQueryData(['tickets'], tickets, {
      updatedAt: Date.now() + 60_000,
    });

    render(
      <QueryClientProvider client={client}>
        <Form start={start} self={self} />
      </QueryClientProvider>,
    );

    return client;
  };

  const field = (): HTMLElement =>
    screen.getByRole('combobox', { name: 'Waits for. Find a ticket by key or title' });
  const options = (): (string | null)[] =>
    screen.queryAllByRole('option').map((option) => option.textContent);
  const active = (): string | null => screen.getByRole('option', { selected: true }).textContent;
  const pickedKeys = (): string[] | undefined => onChange.mock.lastCall?.[0].map((t) => t.key);

  beforeEach(() => {
    user = userEvent.setup();
    onChange = vi.fn();
    onSubmit = vi.fn();
    tickets = [
      listedTicket({ key: 'GM-60', title: 'Billing export', status: 'done' }),
      listedTicket({ key: 'GM-6', title: 'Audit log' }),
      listedTicket({ key: 'GM-8', title: 'Audit export', status: 'ready' }),
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('finds, moves, picks and removes with the keyboard alone', async () => {
    show();
    await user.tab();
    expect(field()).toHaveFocus();
    expect(field()).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('audit');
    expect(field()).toHaveAttribute('aria-expanded', 'true');
    expect(field()).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);
    expect(options()).toEqual(['GM-6Audit logIn progress', 'GM-8Audit exportReady']);
    expect(active()).toContain('GM-6');
    await user.keyboard('{ArrowDown}');
    expect(active()).toContain('GM-8');
    expect(field()).toHaveAttribute(
      'aria-activedescendant',
      screen.getByRole('option', { selected: true }).id,
    );

    await user.keyboard('{ArrowDown}{ArrowUp}{Enter}');
    expect(pickedKeys()).toEqual(['GM-8']);
    expect(field()).toHaveValue('');
    expect(field()).toHaveFocus();
    expect(options()).toEqual([]);

    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Stop waiting for GM-8' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(pickedKeys()).toEqual([]);
    expect(field()).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('opens on the down arrow, without the ticket itself and the picked ones', async () => {
    show([tickets[1]!], tickets[2]!.id);
    await user.click(field());
    expect(options()).toEqual([]);
    await user.keyboard('{ArrowDown}');
    expect(options()).toEqual(['GM-60Billing exportDone']);
  });

  it('picks with the mouse, and keeps the focus in the field', async () => {
    show();
    await user.type(field(), 'gm-60');
    await user.click(screen.getByRole('option', { name: /GM-60/ }));
    expect(pickedKeys()).toEqual(['GM-60']);
    expect(field()).toHaveFocus();
  });

  it('shows a picked ticket as it is now', () => {
    show([{ ...tickets[1]!, title: 'Old title', status: 'ready' }]);
    const row: HTMLElement = within(screen.getByRole('list', { name: 'Waits for' })).getByRole(
      'listitem',
    );

    expect(row).toHaveTextContent('GM-6Audit logIn progress');
  });

  it('keeps the active ticket when a poll reorders the list', async () => {
    const client: QueryClient = show();
    await user.type(field(), 'audit{ArrowDown}');
    act(() => void client.setQueryData(['tickets'], tickets.toReversed()));
    await waitFor(() => expect(options()[0]).toContain('GM-8'));
    expect(active()).toContain('GM-8');
  });

  it('takes Escape only while its list is open', async () => {
    show();
    await user.type(field(), 'audit');
    const first: Event = createEvent.keyDown(field(), { key: 'Escape' });
    fireEvent(field(), first);
    expect(first.defaultPrevented).toBe(true);
    expect(options()).toEqual([]);
    expect(field()).toHaveValue('audit');
    const second: Event = createEvent.keyDown(field(), { key: 'Escape' });
    fireEvent(field(), second);
    expect(second.defaultPrevented).toBe(false);
  });

  it('submits the form on Enter only when it is empty and closed', async () => {
    show();
    await user.type(field(), 'nothing{Enter}{Escape}{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    await user.clear(field());
    await user.keyboard('{Escape}{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it.each([
    { name: '⌘ Enter', init: { key: 'Enter', metaKey: true } },
    { name: 'Ctrl Enter', init: { key: 'Enter', ctrlKey: true } },
    { name: 'the Enter of an IME', init: { key: 'Enter', isComposing: true } },
  ])('leaves $name alone', async ({ init }) => {
    show();
    await user.type(field(), 'audit');
    const event: Event = createEvent.keyDown(field(), init);
    fireEvent(field(), event);
    expect(event.defaultPrevented).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('closes its list when the focus moves on', async () => {
    show();
    await user.type(field(), 'audit');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
    expect(options()).toEqual([]);
  });

  it('says when no ticket matches', async () => {
    show();
    await user.type(field(), 'zebra');
    expect(screen.getByRole('status')).toHaveTextContent('No ticket matches');
    expect(field()).toHaveAttribute('aria-expanded', 'false');
  });

  it('takes no more than 20', async () => {
    const picked: LinkedTicket[] = Array.from({ length: 20 }, (_, i) =>
      linkedTicket({ key: `GM-${100 + i}` }),
    );

    show(picked);
    expect(field()).toHaveAttribute('readonly');
    expect(field()).toHaveAccessibleDescription(FULL);
    await user.click(field());
    await user.keyboard('{ArrowDown}');
    expect(options()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Stop waiting for GM-100' }));
    expect(field()).not.toHaveAttribute('readonly');
    expect(screen.queryByText(FULL)).toBeNull();
  });

  it('takes the 20th, and then no more', async () => {
    const picked: LinkedTicket[] = Array.from({ length: 19 }, () => linkedTicket());
    show(picked);
    await user.type(field(), 'gm-60{Enter}');
    expect(pickedKeys()).toHaveLength(20);
    expect(field()).toHaveAttribute('readonly');
    expect(field()).toHaveFocus();
    expect(field()).toHaveAccessibleDescription(FULL);
  });

  it('says when the tickets cannot be read, and reads them again when asked', async () => {
    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(new Response('{"description":"down"}', { status: 401 })),
    );

    render(
      <QueryClientProvider client={signedIn()}>
        <Form start={[]} />
      </QueryClientProvider>,
    );

    await user.type(field(), 'audit');
    expect(await screen.findByRole('alert')).toHaveTextContent('Can’t show tickets right now');
    const page: Page<TicketSummary> = {
      data: tickets,
      metadata: { limit: 50, page: 1, total: tickets.length },
    };

    vi.mocked(fetch).mockImplementation(() => Promise.resolve(new Response(JSON.stringify(page))));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(options()).toHaveLength(2));
    expect(field()).toHaveFocus();
  });

  it('says it is loading until forge answers', async () => {
    render(
      <QueryClientProvider client={signedIn()}>
        <Form start={[]} />
      </QueryClientProvider>,
    );

    await user.type(field(), 'audit');
    expect(screen.getByRole('status')).toHaveTextContent('Loading tickets…');
  });
});
