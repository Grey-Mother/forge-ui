import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { askStartAnyway, type StartAsk } from '../lib/startAnyway';
import { MemoryRouter, useLocation } from 'react-router';
import { StartAnywayDialog } from './StartAnywayDialog';
import userEvent from '@testing-library/user-event';
import type { LinkedTicket } from '../api/types';
import { linkedTicket, type Within } from '../test/helpers';
import type { ReactNode } from 'react';

describe('StartAnywayDialog', () => {
  let user: ReturnType<typeof userEvent.setup>;
  let start: Mock<() => void>;
  let ticket: LinkedTicket;

  const Where = (): ReactNode => <output aria-label="where">{useLocation().pathname}</output>;
  const where = (): string | null => screen.getByRole('status', { name: 'where' }).textContent;
  const isEnter = (how: string): boolean => how === 'Enter';
  const button = (name: string): HTMLElement => screen.getByRole('button', { name });
  const ask = (over: Partial<StartAsk> = {}): void =>
    act(() => askStartAnyway({ what: 'GM-7', unfinished: [ticket], start, ...over }));

  beforeEach(() => {
    user = userEvent.setup();
    start = vi.fn();
    ticket = linkedTicket();
    render(
      <MemoryRouter>
        <StartAnywayDialog />
        <Where />
      </MemoryRouter>,
    );
  });

  it('shows nothing until a start is refused', () => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('names one unfinished ticket in its title, and counts more', () => {
    ask();
    expect(screen.getByRole('dialog')).toHaveAccessibleName('GM-6 is not done yet. Start anyway?');
    fireEvent.click(button('Not now'));
    ask({ unfinished: [ticket, linkedTicket({ key: 'GM-8' })] });
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      '2 tickets are not done yet. Start anyway?',
    );
  });

  it('lists what the ticket waits for, with its status', () => {
    ask();
    const dialog: Within = within(screen.getByRole('dialog'));
    expect(dialog.getByText('GM-7 waits for:')).toBeInTheDocument();
    expect(dialog.getByRole('listitem')).toHaveTextContent('GM-6 Audit logIn progress');
  });

  it('has the focus on Not now, and by Tab on the rest', async () => {
    ask();
    expect(button('Not now')).toHaveFocus();
    await user.tab();
    expect(button('Start anyway')).toHaveFocus();
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(screen.getByRole('link', { name: 'GM-6 Audit log' })).toHaveFocus();
  });

  it.each([{ name: 'Not now' }, { name: 'Close' }])('starts nothing on $name', async ({ name }) => {
    ask();
    button(name).focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });

  it('starts nothing when the browser closes it, as on Escape', () => {
    ask();
    // NOTE: jsdom does not close a dialog on Escape by itself.
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });

  it('starts once on Start anyway, and closes', async () => {
    ask();
    button('Start anyway').focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(start).toHaveBeenCalledOnce();
  });

  it('answers only the first of two questions with a double-click', async () => {
    const second: Mock<() => void> = vi.fn();
    ask();
    ask({ what: 'GM-9', start: second });
    fireEvent.click(button('Start anyway'), { detail: 1 });
    fireEvent.click(button('Start anyway'), { detail: 2 });
    expect(start).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    expect(screen.getByText('GM-9 waits for:')).toBeInTheDocument();
    expect(button('Not now')).toHaveFocus();
  });

  it.each([{ how: 'a click' }, { how: 'Enter' }])(
    'follows a link on $how, and starts nothing',
    async ({ how }) => {
      ask();
      const link: HTMLElement = screen.getByRole('link', { name: 'GM-6 Audit log' });
      link.focus();
      await (isEnter(how) ? user.keyboard('{Enter}') : user.click(link));
      expect(where()).toBe(`/tickets/${ticket.id}`);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(start).not.toHaveBeenCalled();
    },
  );
});
