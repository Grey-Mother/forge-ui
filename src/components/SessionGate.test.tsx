import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../api/queries';
import { meAs } from '../test/helpers';
import { SessionGate } from './SessionGate';

const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const answer = (body: unknown, status = 200) =>
  fetchMock.mockImplementation(() => Promise.resolve(json(body, status)));
const signedOut = () => answer({ description: 'Sign in' }, 401);

function Page() {
  const { pathname, search } = useLocation();
  return (
    <>
      <input aria-label="Note" />
      <p>{pathname + search}</p>
    </>
  );
}

function open(entry = '/') {
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <SessionGate>
          <Page />
        </SessionGate>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return client;
}

/** The network goes away and comes back. */
const reconnect = () =>
  act(async () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await Promise.resolve();
  });

const button = () => screen.findByRole('link', { name: 'Continue with Google' });

async function leaveForGoogle() {
  const link = await button();
  link.addEventListener('click', (e) => e.preventDefault());
  await userEvent.click(link);
  cleanup();
}

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  sessionStorage.clear();
});

describe('SessionGate', () => {
  it('shows the app to someone who is signed in', async () => {
    answer(meAs('viewer'));
    open('/tickets');
    expect(await screen.findByText('/tickets')).toBeInTheDocument();
  });

  it('shows everyone else one button, to forge’s sign-in', async () => {
    signedOut();
    open();
    expect(await button()).toHaveAttribute('href', '/api/v1/auth/login');
    expect(screen.queryByLabelText('Note')).not.toBeInTheDocument();
  });

  it.each([
    { reason: 'no_access', heading: 'You’re not invited yet' },
    { reason: 'failed', heading: 'Sign-in did not finish' },
    { reason: 'signed_out', heading: 'You are signed out' },
    { reason: 'anything', heading: 'Welcome to Forge' },
  ])('says what happened for ?signin=$reason', async ({ reason, heading }) => {
    signedOut();
    open(`/?signin=${reason}`);
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  });

  it.each([
    { nickname: undefined, heading: 'Welcome back, Maya' },
    { nickname: 'Captain M', heading: 'Welcome back, Captain M' },
  ])('greets who signed in last in this browser: $heading', async ({ nickname, heading }) => {
    answer({ ...meAs('member'), nickname });
    open();
    await screen.findByLabelText('Note');
    cleanup();
    signedOut();
    open();
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByText('MC')).toBeInTheDocument();
  });

  it.each(['{', 'null', '{"name":"Maya"}', '{"name":"Maya","initials":"M","color":"red;"}'])(
    'greets everyone alike when the browser kept %s',
    async (kept) => {
      localStorage.setItem('forge-ui:last-person', kept);
      signedOut();
      open();
      expect(await screen.findByRole('heading', { name: 'Welcome to Forge' })).toBeInTheDocument();
    },
  );

  it('goes on to the page that was asked for before the sign-in, once', async () => {
    signedOut();
    open('/tickets/t1?tab=runs');
    await leaveForGoogle();
    // NOTE: a try that failed lands on the front page, and must not replace the page asked for.
    open('/?signin=failed');
    await leaveForGoogle();

    answer(meAs('member'));
    open('/');
    expect(await screen.findByText('/tickets/t1?tab=runs')).toBeInTheDocument();
    expect(sessionStorage).toHaveLength(0);
  });

  it('stays on a page the person opened themselves, and forgets the one before', async () => {
    sessionStorage.setItem('return-to', '/tickets/t1');
    answer(meAs('member'));
    open('/people');
    await screen.findByLabelText('Note');
    await waitFor(() => expect(sessionStorage).toHaveLength(0));
    await act(() => Promise.resolve());
    expect(screen.getByText('/people')).toBeInTheDocument();
  });

  it('never goes to another site', async () => {
    sessionStorage.setItem('return-to', '//evil.example');
    answer(meAs('member'));
    open('/');
    expect(await screen.findByText('/')).toBeInTheDocument();
  });

  it('keeps what was typed when the session ends, and goes on when it is back', async () => {
    answer(meAs('member'));
    const client = open('/tickets');
    await userEvent.type(await screen.findByLabelText('Note'), 'half a sentence');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    signedOut();
    await client.invalidateQueries({ queryKey: ['me'] });
    const dialog = await screen.findByRole('dialog', { name: 'You have been signed out' });
    expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false);
    act(() => (dialog as HTMLDialogElement).close());
    expect(dialog).toHaveAttribute('open');
    expect(screen.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute(
      'target',
      '_blank',
    );
    expect(screen.getByLabelText('Note')).toHaveValue('half a sentence');

    // NOTE: the sign-in is made in another tab, so only the poll can notice it.
    answer(meAs('member'));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Note')).toHaveValue('half a sentence');
  });

  it('leaves for the signed-out page when the person signs out in another tab', async () => {
    answer(meAs('member'));
    open('/tickets');
    await screen.findByLabelText('Note');
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    const otherTab = new BroadcastChannel('forge-ui:sign-out');
    otherTab.postMessage('signed_out');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/?signin=signed_out'));
    otherTab.close();
  });

  it('does not take a forge that stops answering for a way back in', async () => {
    answer(meAs('member'));
    const client = open('/');
    await screen.findByLabelText('Note');
    signedOut();
    await client.invalidateQueries({ queryKey: ['me'] });
    await screen.findByRole('dialog');
    answer({ description: 'Bad gateway' }, 404);
    await client.invalidateQueries({ queryKey: ['me'] });
    await waitFor(() => expect(client.getQueryState(['me'])?.error?.message).toMatch(/gateway/));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('loads the app anew when another person signed in while this tab was away', async () => {
    answer(meAs('member'));
    open('/');
    await screen.findByLabelText('Note');
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    answer({ ...meAs('viewer'), id: 'u-noa' });
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
  });

  it('leaves the sign-in page as it is when the network comes back', async () => {
    signedOut();
    open();
    const link = await button();
    await reconnect();
    expect(link).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('asks again when the network comes back and forge had not answered', async () => {
    answer({ description: 'No' }, 403);
    open();
    await screen.findByRole('button', { name: 'Try again' });
    answer(meAs('member'));
    await reconnect();
    expect(await screen.findByLabelText('Note')).toBeInTheDocument();
  });

  it('offers another try when forge does not answer', async () => {
    answer({ description: 'Not now' }, 403);
    open();
    expect(
      await screen.findByRole('heading', { name: 'Forge is not answering' }),
    ).toBeInTheDocument();
    answer(meAs('member'));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Note')).toBeInTheDocument();
  });
});
