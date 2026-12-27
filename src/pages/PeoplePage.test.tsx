import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiCredential, InviteUser, Role, UpdateUser, User } from '../api/types';
import { ChangeRoleDialog } from '../components/ChangeRoleDialog';
import { ToastProbe, meAs, signedIn, toastText, writes } from '../test/helpers';
import { Component as PeoplePage } from './PeoplePage';

const unnamed = (name: string, over: Partial<User> = {}): User => ({
  id: `u-${name.toLowerCase()}`,
  email: `${name.toLowerCase()}@example.com`,
  role: 'member',
  status: 'active',
  invited_by: 'maya@example.com',
  created: '2026-12-02T10:00:00.000Z',
  modified: '2026-12-02T10:00:00.000Z',
  ...over,
});

const person = (name: string, over: Partial<User> = {}): User => ({
  ...unnamed(name),
  name: `${name} Levi`,
  ...over,
});

const PEOPLE: User[] = [
  person('Maya', { name: 'Maya Cohen', role: 'admin' }),
  person('Noa', { role: 'approver' }),
  unnamed('sam', { status: 'invited' }),
  person('Jonas', { status: 'disabled', role: 'approver' }),
];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const taken = () => json({ description: 'Already there' }, 409);

/** A forge with these people: an email it knows is refused, and a change answers with the person. */
function renderPeople({
  role = 'admin',
  people = PEOPLE,
  refusal,
  removePlan = () => new Response(null, { status: 204 }),
}: {
  role?: Role;
  people?: User[];
  refusal?: () => Response;
  /** What forge answers when an admin removes someone's AI plan. */
  removePlan?: () => Response;
} = {}) {
  const fetchMock = vi.fn<typeof fetch>((input, init) => {
    const url = String(input);
    const body = init?.body
      ? (JSON.parse(String(init.body)) as InviteUser & UpdateUser)
      : undefined;
    if (url.endsWith('/users/me')) return Promise.resolve(json(meAs(role)));
    if (url.includes('/ai-credentials')) return Promise.resolve(removePlan());
    if (body && refusal) return Promise.resolve(refusal());
    if (init?.method === 'POST')
      return Promise.resolve(
        people.some(({ email }) => email === body?.email)
          ? taken()
          : json(unnamed(String(body?.email).split('@')[0]!, { status: 'invited' }), 201),
      );
    if (init?.method === 'PATCH') {
      const user = people.find(({ id }) => url.endsWith(id))!;
      // NOTE: forge takes a restored person back as invited.
      const status = body?.status === 'active' ? 'invited' : (body?.status ?? user.status);
      return Promise.resolve(json({ ...user, ...body, status }));
    }
    return Promise.resolve(json({ data: people, metadata: { total: people.length } }));
  });
  vi.stubGlobal('fetch', fetchMock);

  return render(
    <QueryClientProvider client={signedIn(role)}>
      <PeoplePage />
      <ToastProbe />
    </QueryClientProvider>,
  );
}

const row = async (name: string) =>
  within(await screen.findByRole('row', { name: RegExp(`^${name}`) }));
const press = async (name: string | RegExp) =>
  userEvent.click((await screen.findAllByRole('button', { name }))[0]!);

async function invite(emails: string, role?: string) {
  await press('Invite people');
  await userEvent.type(screen.getByLabelText('Work emails, one per line'), emails);
  if (role) await userEvent.click(screen.getByRole('radio', { name: RegExp(`^${role}`) }));
  await press('Invite');
}

afterEach(() => vi.unstubAllGlobals());

describe('People', () => {
  it('keeps who has access, who is only invited and who was removed apart', async () => {
    renderPeople();
    const list = async (name: RegExp) => within(await screen.findByRole('region', { name }));
    const here = await list(/^Have access 2/);
    const pending = await list(/^Pending invites 1/);
    expect(here.getByText('Noa Levi')).toBeInTheDocument();
    expect(here.queryByText('sam@example.com')).not.toBeInTheDocument();
    expect(pending.getByText('sam@example.com')).toBeInTheDocument();
    expect(screen.getByText('Removed (1)')).toBeInTheDocument();
    expect((await row('Maya Cohen')).getByText('You')).toBeInTheDocument();
  });

  it('gives an admin no way to change their own access', async () => {
    renderPeople();
    const mine = await row('Maya Cohen');
    expect(mine.queryByRole('button')).not.toBeInTheDocument();
    expect(mine.getAllByText('You can’t change your own access.')).not.toHaveLength(0);
  });

  it.each<Role>(['viewer', 'member', 'approver'])('only shows the list to a %s', async (role) => {
    renderPeople({ role });
    await row('Noa Levi');
    expect(screen.getByText('Only admins can change this. Ask Maya Cohen.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says why people could not load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ description: 'Not today' }, 403))),
    );
    render(
      <QueryClientProvider client={signedIn()}>
        <PeoplePage />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Not today');
  });
});

describe('Inviting', () => {
  it('asks for an address and a role before it sends anything', async () => {
    renderPeople();
    await invite('maya@example');
    expect(screen.getByText('Check this address: maya@example')).toBeInTheDocument();
    expect(screen.getByText('Choose a role.')).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('invites each address once and hands over the address to share', async () => {
    renderPeople();
    await invite('Ada@example.com, lia@example.com ada@example.com', 'Viewer');
    expect(await screen.findByRole('heading', { name: '2 people invited' })).toHaveFocus();
    expect(writes().map(({ body }) => body)).toEqual([
      { email: 'ada@example.com', role: 'viewer' },
      { email: 'lia@example.com', role: 'viewer' },
    ]);
    expect(screen.getByText(window.location.origin)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Write an email' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^mailto:ada%40example.com,lia%40example.com\?/),
    );
  });

  it('says who is here already, and restores who was removed', async () => {
    renderPeople();
    await invite('noa@example.com sam@example.com jonas@example.com', 'Member');
    await screen.findByRole('heading', { name: 'Nobody new was invited' });
    expect(
      screen.getByText('Noa Levi (noa@example.com) already has access as Approver.'),
    ).toBeInTheDocument();
    expect(screen.getByText('sam@example.com is already invited as Member.')).toBeInTheDocument();
    await press('Restore as Member');
    expect(
      await screen.findByText('Jonas Levi (jonas@example.com) is invited again as Member.'),
    ).toBeInTheDocument();
    expect(writes().at(-1)?.body).toEqual({ status: 'active', role: 'member' });
  });

  it('keeps what forge said about an address it did not take', async () => {
    renderPeople({ refusal: () => json({ description: 'No such domain' }, 400) });
    await invite('ada@example.com', 'Member');
    expect(
      await screen.findByText(/ada@example.com could not be invited. No such domain/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('says how trying again went, and starts the next invite clean', async () => {
    let refusal = () => json({ description: 'Not now' }, 400);
    renderPeople({ refusal: () => refusal() });
    await invite('ada@example.com', 'Member');
    await screen.findByText(/could not be invited/);
    refusal = () => json({ description: 'Your role cannot do this' }, 403);
    await press('Try again');
    expect(await screen.findByText('Your role cannot do this')).toBeInTheDocument();
    await press('Invite more');
    expect(screen.queryByText('Your role cannot do this')).not.toBeInTheDocument();
  });

  it('starts the next invite with the addresses that failed', async () => {
    renderPeople({ refusal: () => json({ description: 'No such domain' }, 400) });
    await invite('ada@example.com lia@example.com', 'Member');
    await screen.findByRole('heading', { name: 'Nobody new was invited' });
    await press('Invite more');
    const field: HTMLElement = screen.getByLabelText('Work emails, one per line');
    expect(field).toHaveValue('ada@example.com\nlia@example.com');
    expect(field).toHaveFocus();
  });

  it('does not call an invite refused when forge’s answer never came', async () => {
    renderPeople({ refusal: () => new Response('<html>Gateway Time-out</html>', { status: 504 }) });
    await invite('ada@example.com', 'Member');
    await screen.findByRole('heading', { name: 'It is not clear who was invited' });
    expect(screen.getByRole('listitem')).toHaveTextContent(
      "ada@example.com: Forge's proxy answered 504. It may have gone through. Check before you try again.",
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('copies the address to share', async () => {
    const user = userEvent.setup();
    renderPeople();
    await press('Share the address with sam@example.com');
    expect(screen.getByRole('dialog', { name: 'Share the address' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(window.location.origin);
  });

  it('keeps the dialog when text selected in it is let go outside', async () => {
    const user = userEvent.setup();
    renderPeople();
    await press('Invite people');
    const dialog = screen.getByRole('dialog', { name: 'Invite people' });
    const field = screen.getByLabelText('Work emails, one per line');
    await user.pointer([{ keys: '[MouseLeft>]', target: field }, { target: dialog }]);
    await user.pointer({ keys: '[/MouseLeft]', target: dialog });
    expect(dialog).toBeInTheDocument();
    await user.click(dialog);
    expect(dialog).not.toBeInTheDocument();
  });
});

describe('Changing access', () => {
  it('changes a role', async () => {
    renderPeople();
    await press(/Change the role of Noa Levi/);
    expect(screen.getByRole('radio', { name: /^Approver/ })).toHaveFocus();
    await userEvent.click(screen.getByRole('radio', { name: /^Admin/ }));
    await press('Save');
    await waitFor(() => expect(toastText()).toBe('Noa Levi (noa@example.com) is now an Admin.'));
    expect(writes()).toEqual([
      { url: '/api/v1/users/u-noa', method: 'PATCH', body: { role: 'admin' } },
    ]);
  });

  it('asks before it removes someone, with the safe answer focused', async () => {
    renderPeople();
    await press('Remove Noa Levi');
    expect(screen.getByRole('button', { name: 'Keep access' })).toHaveFocus();
    expect(writes()).toEqual([]);
    await press('Remove access');
    await waitFor(() => expect(toastText()).toBe('Noa Levi (noa@example.com) was removed.'));
    expect(writes()[0]?.body).toEqual({ status: 'disabled' });
  });

  it('gives the focus back to the button that opened a dialog', async () => {
    renderPeople();
    await press(/Change the role of Noa Levi/);
    await press('Cancel');
    expect(screen.getByRole('button', { name: /Change the role of Noa Levi/ })).toHaveFocus();
  });

  it('takes the focus to the heading when the button went with the removed person', async () => {
    const people = [...PEOPLE];
    renderPeople({ people });
    await press('Remove Noa Levi');
    people.splice(1, 1);
    await press('Remove access');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const heading = screen.getByRole('heading', { name: /^Who has/ });
    expect(heading.closest('[tabindex="-1"]')).toHaveFocus();
  });

  it('holds the dialog open while a role is being saved', () => {
    const onClose = vi.fn();
    render(<ChangeRoleDialog user={PEOPLE[1]!} busy onSave={vi.fn()} onClose={onClose} />);
    fireEvent.submit(screen.getByRole('button', { name: 'Saving…' }).closest('form')!);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('explains in the dialog why a permanent admin stays', async () => {
    renderPeople({ refusal: () => json({ description: 'noa is set in ADMIN_EMAILS' }, 409) });
    await press('Remove Noa Levi');
    await press('Remove access');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'noa@example.com is a permanent admin.',
    );
  });

  it('restores someone in one click', async () => {
    renderPeople();
    await row('Noa Levi');
    await userEvent.click(screen.getByText('Removed (1)'));
    await press('Restore as Approver: Jonas Levi');
    const says = { name: 'Jonas Levi (jonas@example.com) is invited again' };
    expect(await screen.findByRole('dialog', says)).toBeInTheDocument();
    expect(toastText()).toBe('');
  });

  it('leaves the dialog that is open when someone is restored, and says it in a toast', async () => {
    renderPeople();
    await row('Noa Levi');
    await userEvent.click(screen.getByText('Removed (1)'));
    const restore = screen.getAllByRole('button', { name: /^Restore as/ })[0]!;
    act(() => {
      restore.click();
      screen.getByRole('button', { name: 'Invite people' }).click();
    });
    await waitFor(() =>
      expect(toastText()).toBe('Jonas Levi (jonas@example.com) is invited again.'),
    );
    expect(screen.getByRole('dialog', { name: 'Invite people' })).toBeInTheDocument();
  });
});

describe('AI plans', () => {
  const NOAS: AiCredential = {
    user_id: 'u-noa',
    provider: 'claude',
    created: '2026-12-22T10:15:00.000Z',
  };
  const REMOVE: string = 'Remove plan of Noa Levi';
  const CONFIRM: string = 'Click again to remove plan of Noa Levi';
  let people: User[];

  beforeEach(() => {
    people = PEOPLE.map((user) =>
      user.id === NOAS.user_id ? { ...user, ai_credentials: [NOAS] } : { ...user },
    );
  });

  it('shows an admin who has one, and removes it on the second click', async () => {
    const removePlan = () => {
      for (const user of people) delete user.ai_credentials;
      return new Response(null, { status: 204 });
    };
    renderPeople({ people, removePlan });
    expect(await screen.findAllByText('Claude plan')).toHaveLength(1);
    const noa = await row('Noa Levi');
    expect(noa.getByText('Claude plan')).toBeInTheDocument();
    await press(REMOVE);
    expect(writes()).toEqual([]);
    await press(CONFIRM);
    await waitFor(() => expect(screen.queryByText('Claude plan')).not.toBeInTheDocument());
    expect(toastText()).toBe('The Claude plan of Noa Levi was removed.');
    expect(writes()).toEqual([
      { url: '/api/v1/users/u-noa/ai-credentials/claude', method: 'DELETE' },
    ]);
  });

  it('says why forge did not remove one', async () => {
    renderPeople({ people, removePlan: () => json({ description: 'Not now' }, 500) });
    await press(REMOVE);
    await press(CONFIRM);
    await waitFor(() => expect(toastText()).toBe('Not now'));
    expect(screen.getByText('Claude plan')).toBeInTheDocument();
  });
});
