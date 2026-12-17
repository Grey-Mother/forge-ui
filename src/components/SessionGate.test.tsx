import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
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

const button = () => screen.findByRole('link', { name: 'Sign in with Google' });

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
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
    ['no_access', 'This account has no access.'],
    ['failed', 'Sign-in did not finish.'],
    ['signed_out', 'You are signed out.'],
    ['anything', 'Sign in to Grey Mother.'],
  ])('says what happened for ?signin=%s', async (reason, heading) => {
    signedOut();
    open(`/?signin=${reason}`);
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  });

  it('goes on to the page that was asked for before the sign-in, once', async () => {
    signedOut();
    open('/tickets/t1?tab=runs');
    const link = await button();
    link.addEventListener('click', (e) => e.preventDefault());
    await userEvent.click(link);
    document.body.innerHTML = '';

    answer(meAs('member'));
    open('/');
    expect(await screen.findByText('/tickets/t1?tab=runs')).toBeInTheDocument();
    expect(sessionStorage).toHaveLength(0);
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
    signedOut();
    await client.invalidateQueries({ queryKey: ['me'] });
    expect(
      await screen.findByRole('dialog', { name: 'You have been signed out' }),
    ).toBeInTheDocument();
    expect(await button()).toHaveAttribute('target', '_blank');
    expect(screen.getByLabelText('Note')).toHaveValue('half a sentence');

    answer(meAs('member'));
    await client.invalidateQueries({ queryKey: ['me'] });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Note')).toHaveValue('half a sentence');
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

  it('loads the app anew when another person signs in', async () => {
    answer(meAs('member'));
    const client = open('/');
    await screen.findByLabelText('Note');
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    answer({ ...meAs('viewer'), id: 'u-noa' });
    await client.invalidateQueries({ queryKey: ['me'] });
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
  });

  it('offers another try when forge does not answer', async () => {
    answer({ description: 'Not now' }, 403);
    open();
    expect(
      await screen.findByRole('heading', { name: 'Grey Mother is not answering.' }),
    ).toBeInTheDocument();
    answer(meAs('member'));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Note')).toBeInTheDocument();
  });
});
