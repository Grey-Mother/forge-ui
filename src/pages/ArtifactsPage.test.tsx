import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../api/types';
import { dropDrafts } from '../lib/drafts';
import { toast, useToast } from '../lib/toast';
import { signedIn } from '../test/helpers';
import { Component as ArtifactsPage } from './ArtifactsPage';

const NOW: string = new Date().toISOString();
const artifact = (id: string, type: string, name: string) => ({
  id,
  type,
  name,
  user_id: '*',
  created: NOW,
  modified: NOW,
  tickets: [] as unknown[],
});
const PLAN = artifact('a1', 'plan', 'Flow metrics');
const DATA = artifact('a2', 'data', 'Runs and cost');
const NOA = { id: 'u1', email: 'noa@example.com', nickname: 'Noa', role: 'member' };
const LINK = { ...artifact('a3', 'link', 'Checkout board'), user_id: NOA.email };
const TICKET = {
  id: 't1',
  key: 'GM-017',
  title: 'Metrics',
  station: 'plan',
  status: 'waiting',
  created: NOW,
};

const IMAGE = {
  ...artifact('a4', 'image', 'After the change'),
  image: { stage: 'after', screen: 'Board', size: 'desktop' },
};

/** The tickets that have the plan. */
let onPlan = [TICKET];
/** Answers a request in forge's place, for a test that needs it late or refused. */
let answer: (call: string) => Promise<Response> | undefined;

const list = (data: unknown[]) => ({ data, metadata: { total: data.length } });
/** What forge answers. */
const bodyOf = (method: string, url: string): unknown => {
  if (method === 'DELETE') return undefined;
  if (url.includes('/v1/users?')) return list([NOA]);
  if (url.includes('/v1/tickets?')) return list([TICKET]);
  if (url.includes('/v1/artifacts?')) return list([{ ...PLAN, tickets: onPlan }, DATA, LINK]);
  return { ...DATA, content: 'Stage,Runs\nPlan,2' };
};

const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const method = init?.method ?? 'GET';
  const own = answer(`${method} ${url}`);
  if (own) return own;
  if (method === 'DELETE' && url.includes('/v1/tickets/t1/artifacts/')) onPlan = [];
  return Promise.resolve(new Response(JSON.stringify(bodyOf(method, url))));
});
const writes = (): string[] =>
  fetchMock.mock.calls.flatMap(([url, init]) => (init?.method ? [`${init.method} ${url}`] : []));
/** Where the app's shell shows them. */
function Toast() {
  return <p data-testid="toast">{useToast().text}</p>;
}
function Address() {
  return <p data-testid="address">{useLocation().search}</p>;
}
const address = () => screen.getByTestId('address').textContent;
const toasted = (text: string) =>
  waitFor(() => expect(screen.getByTestId('toast').textContent).toBe(text));
const row = (name: RegExp) => screen.queryByRole('button', { name });
const press = (key: string) => fireEvent.keyDown(document.body, { key });

const renderAs = (role: Role, at: string = '/artifacts') => {
  const client = signedIn(role);
  client.setDefaultOptions({ queries: { retry: false } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <ArtifactsPage />
        <Toast />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  toast('');
  onPlan = [TICKET];
  answer = () => undefined;
  vi.stubGlobal('fetch', fetchMock);
  renderAs('admin');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

it('keeps an artifact its ticket has, and detaches it', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Flow metrics/ }));
  await screen.findByText('1 ticket');
  // Escape leaves the picker, not the card.
  fireEvent.click(screen.getByRole('button', { name: 'Attach to a ticket' }));
  fireEvent.keyDown(screen.getByLabelText('Find a ticket'), { key: 'Escape' });
  expect(screen.getByRole('heading', { name: 'Flow metrics' }).closest('[inert]')).toBeNull();
  press('Backspace');
  expect(screen.queryByText('Undo')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Detach from GM-017' }));
  await screen.findByText('No tickets yet');
  await waitFor(() => expect(writes()).toEqual(['DELETE /api/v1/tickets/t1/artifacts/a1']));
});

it('opens the artifact a link names, and closes it for good', async () => {
  cleanup();
  renderAs('admin', '/artifacts?type=data&id=a2');
  await screen.findByRole('region', { name: 'Runs and cost' });
  press('Escape');
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Runs and cost' })).toBeNull());
  expect(address()).toBe('?type=data');
});

it('says so when the artifact a link names is gone', async () => {
  cleanup();
  renderAs('admin', '/artifacts?type=data&id=gone');
  await toasted('That artifact was not found. It may have been deleted.');
  expect(address()).toBe('?type=data');
  expect(row(/Runs and cost/)).toBeInTheDocument();
});

it('opens an artifact in a drawer, and closes it back to its card', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Runs and cost/ }));
  // The whole card shimmers until its content is in.
  expect(screen.getByRole('region', { name: 'Runs and cost' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(screen.queryByRole('button', { name: 'Open ↗' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Open ↗' }));
  const drawer = within(screen.getByRole('dialog', { name: 'Runs and cost' }));
  await drawer.findByRole('cell', { name: 'Plan' });
  fireEvent.click(drawer.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Open ↗' }).closest('[inert]')).toBeNull();
});

it('goes to the ticket of an artifact', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Flow metrics/ }));
  const link = await screen.findByRole('link', { name: /GM-017/ });
  expect(link).toHaveAttribute('href', '/tickets/t1');
});

it('puts an artifact on the whole page, and the next one too', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Runs and cost/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open ↗' }));
  fireEvent.click(screen.getByRole('button', { name: 'Expand to the whole page' }));
  const full = screen.getByRole('dialog');
  expect(full).toHaveClass('tk-full');
  fireEvent.click(within(full).getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open ↗' }));
  expect(screen.getByRole('dialog')).toHaveClass('tk-full');
  fireEvent.click(screen.getByRole('button', { name: 'Shrink' }));
  expect(screen.getByRole('dialog')).not.toHaveClass('tk-full');
});

it('edits an artifact, and keeps what was typed when the card closes', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Runs and cost/ }));
  await screen.findByRole('cell', { name: 'Plan' });
  press('e');
  const name = screen.getByLabelText('Name');
  fireEvent.change(name, { target: { value: 'Runs' } });
  fireEvent.keyDown(name, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: /Runs and cost/ }));
  expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Runs');

  // Leaving the page keeps it too.
  cleanup();
  renderAs('admin');
  fireEvent.click(await screen.findByRole('button', { name: /Runs and cost/ }));
  expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Runs');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(writes()).toEqual(['PATCH /api/v1/artifacts/a2']));
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
  expect(JSON.parse(String(patch?.[1]?.body))).toEqual({
    name: 'Runs',
    content: 'Stage,Runs\nPlan,2',
  });
  await screen.findByRole('region', { name: 'Runs and cost' });
});

it('shows an image, which nobody can write or edit here', async () => {
  answer = (call) => {
    if (call.includes('/v1/artifacts?'))
      return Promise.resolve(new Response(JSON.stringify(list([PLAN, IMAGE]))));
    if (!call.endsWith('/v1/artifacts/a4')) return undefined;
    const content = 'data:image/png;base64,iVBORw0KGgo=';
    return Promise.resolve(new Response(JSON.stringify({ ...IMAGE, content })));
  };
  cleanup();
  renderAs('admin');
  await screen.findByRole('button', { name: /Flow metrics/ });
  fireEvent.click(screen.getByRole('button', { name: 'Images' }));
  expect(row(/Flow metrics/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /After the change/ }));
  expect(await screen.findByRole('img', { name: 'Board, desktop, after' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /to delete/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /to edit/ })).toBeNull();
  press('e');
  expect(screen.queryByRole('form')).toBeNull();

  press('n');
  const composer = within(await screen.findByRole('form', { name: 'New artifact' }));
  expect(composer.getByRole('button', { name: 'Link' })).toBeInTheDocument();
  expect(composer.queryByRole('button', { name: 'Image' })).toBeNull();
});

describe('an edit', () => {
  const WAS = { ...DATA, content: 'Stage,Runs\nPlan,2' };
  const THEIRS = { ...WAS, content: 'Theirs', modified: '2030-01-01T00:00:00.000Z' };
  const open = () => fireEvent.click(screen.getByRole('button', { name: /Runs and cost/ }));
  const content = () => screen.getByLabelText('Content');
  const escape = () => fireEvent.keyDown(content(), { key: 'Escape' });
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  beforeEach(async () => {
    dropDrafts();
    await screen.findByRole('button', { name: /Runs and cost/ });
    open();
    await screen.findByRole('cell', { name: 'Plan' });
    press('e');
    fireEvent.change(content(), { target: { value: 'Mine' } });
  });

  /** Someone else saved it while this edit was being written. */
  const changeMeanwhile = async () => {
    answer = (call) =>
      call === 'GET /api/v1/artifacts/a2' ? Promise.resolve(reply(THEIRS)) : undefined;
    save();
    await screen.findByText(/This changed since you started/);
  };

  it('is not saved over a newer version until the person says so', async () => {
    await changeMeanwhile();
    await toasted('“Runs and cost” changed since you started, so your edit is not saved yet.');
    expect(writes()).toEqual([]);
    expect(content()).toHaveValue('Mine');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }));
    save();
    await waitFor(() => expect(writes()).toEqual(['PATCH /api/v1/artifacts/a2']));
  });

  it('can start over from the newer version', async () => {
    await changeMeanwhile();
    fireEvent.click(screen.getByRole('button', { name: 'Take the new one' }));
    expect(content()).toHaveValue('Theirs');
    expect(screen.queryByText(/This changed since you started/)).toBeNull();
  });

  /** Saves, closes the editor, and hands back the way to let forge answer. */
  const saveAndClose = async () => {
    let done: (response: Response) => void = () => {};
    answer = (call) => (call.startsWith('PATCH') ? new Promise((r) => (done = r)) : undefined);
    save();
    await waitFor(() => expect(writes()).toEqual(['PATCH /api/v1/artifacts/a2']));
    escape();
    return (response: Response) => act(async () => done(response));
  };

  it('is let go once saved, also when the editor was closed by then', async () => {
    const respond = await saveAndClose();
    await respond(reply(WAS));
    open();
    await screen.findByRole('cell', { name: 'Plan' });
    expect(screen.queryByLabelText('Content')).toBeNull();
  });

  it('says why it was refused, and keeps it, also when the editor was closed by then', async () => {
    const respond = await saveAndClose();
    await respond(reply({ error: { message: 'Not allowed' } }, 409));
    await waitFor(() => expect(screen.getByTestId('toast').textContent).not.toBe(''));
    open();
    expect(content()).toHaveValue('Mine');
  });
});

it('sends a delete only once it can no longer be undone', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Runs and cost/ }));
  await screen.findByRole('cell', { name: 'Plan' });
  await screen.findByText('No tickets yet');
  vi.useFakeTimers();
  press('Backspace');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await act(() => vi.advanceTimersByTimeAsync(8000));
  expect(writes()).toEqual([]);

  press('Backspace');
  expect(screen.queryByRole('button', { name: /Runs and cost/ })).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(6900));
  expect(writes()).toEqual([]);
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(writes()).toEqual(['DELETE /api/v1/artifacts/a2']);
});

it('starts a new artifact in its content, and stays in the name while it is typed', async () => {
  await screen.findByRole('button', { name: /Flow metrics/ });
  press('n');
  expect(screen.getByLabelText('Content')).toHaveFocus();
  const name = screen.getByLabelText('Name');
  name.focus();
  fireEvent.change(name, { target: { value: 'F' } });
  expect(name).toHaveFocus();
});

it('tells what a new artifact is from its text, and names it', async () => {
  await screen.findByRole('button', { name: /Flow metrics/ });
  press('n');
  const add = screen.getByRole('button', { name: 'Add artifact' });
  expect(add).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByLabelText('Content'), { target: { value: 'example.com/docs' } });
  expect(screen.getByLabelText('Name')).toHaveProperty('value', 'example.com/docs');
  fireEvent.click(add);
  await waitFor(() => expect(writes()).toEqual(['POST /api/v1/artifacts']));
  // It opens once it is saved.
  await screen.findByRole('region', { name: 'Runs and cost' });
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
  expect(JSON.parse(String(post?.[1]?.body))).toEqual({
    type: 'link',
    name: 'example.com/docs',
    content: 'https://example.com/docs',
  });
});

describe('deletes', () => {
  const refusal = () => new Response('{"description":"Forge said no"}', { status: 409 });
  /** Opens the first artifact, deletes it, and a second later the other, which opens by itself. */
  const deleteBoth = async () => {
    cleanup();
    onPlan = [];
    renderAs('admin');
    fireEvent.click(await screen.findByRole('button', { name: /Flow metrics/ }));
    await screen.findByText('No tickets yet');
    vi.useFakeTimers();
    press('Backspace');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    press('Backspace');
  };

  it('gives each its own time, and offers the newest one still waiting', async () => {
    await deleteBoth();
    expect(writes()).toEqual([]);
    expect(screen.getByText('Deleted “Runs and cost”')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(row(/Runs and cost/)).toBeInTheDocument();
    expect(screen.getByText('Deleted “Flow metrics”')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5900));
    expect(writes()).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(writes()).toEqual(['DELETE /api/v1/artifacts/a1']);
    expect(screen.queryByText('Undo')).toBeNull();
  });

  it('sends all that wait when the page is left', async () => {
    await deleteBoth();
    cleanup();
    await vi.advanceTimersByTimeAsync(0);
    expect(writes()).toEqual(['DELETE /api/v1/artifacts/a1', 'DELETE /api/v1/artifacts/a2']);
  });

  it('brings back the one forge refuses, with another still in flight', async () => {
    let refuse: (response: Response) => void = () => {};
    answer = (call) => {
      if (call === 'DELETE /api/v1/artifacts/a1') return new Promise((done) => (refuse = done));
      return call.startsWith('DELETE') ? new Promise(() => {}) : undefined;
    };
    await deleteBoth();
    await act(() => vi.advanceTimersByTimeAsync(8000));
    expect(writes()).toHaveLength(2);
    expect(row(/Flow metrics/)).toBeNull();
    refuse(refusal());
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(row(/Flow metrics/)).toBeInTheDocument();
    expect(row(/Runs and cost/)).toBeNull();
    expect(screen.getByTestId('toast').textContent).toBe('Forge said no');
  });
});

describe('drafts', () => {
  const drop = (file: File) =>
    fireEvent.drop(screen.getByRole('region', { name: 'Artifacts' }), {
      dataTransfer: { types: ['Files'], files: [file] },
    });
  const write = (value: string) =>
    fireEvent.change(screen.getByLabelText('Content'), { target: { value } });
  const openDraft = async () => {
    await screen.findByRole('button', { name: /Flow metrics/ });
    press('n');
  };
  /** Adds the draft, and hands back the way to let forge answer. */
  const addSlowly = () => {
    let saved: (response: Response) => void = () => {};
    answer = (call) =>
      call.startsWith('POST') ? new Promise((done) => (saved = done)) : undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Add artifact' }));
    return async () => {
      await waitFor(() => expect(writes()).toEqual(['POST /api/v1/artifacts']));
      await act(async () => saved(new Response(JSON.stringify(DATA))));
    };
  };
  const close = () => fireEvent.keyDown(screen.getByLabelText('Content'), { key: 'Escape' });

  it('takes a dropped file only while it is empty', async () => {
    await openDraft();
    drop(new File(['# Dropped'], 'notes.md'));
    await waitFor(() => expect(screen.getByLabelText('Content')).toHaveValue('# Dropped'));
    drop(new File(['# Another'], 'other.md'));
    await toasted('Your draft already has text, so the file was left out.');
    expect(screen.getByLabelText('Content')).toHaveValue('# Dropped');
  });

  it('takes no dropped image', async () => {
    await openDraft();
    drop(new File(['\u0089PNG\0'], 'board.png'));
    await toasted('Only text can be added here. For an image or another file, paste a link to it.');
    expect(screen.getByLabelText('Content')).toHaveValue('');
  });

  it('says so when what was dropped cannot be read', async () => {
    await openDraft();
    const folder = new File([], 'folder');
    folder.text = () => Promise.reject(new DOMException('', 'NotFoundError'));
    drop(folder);
    await toasted('That could not be read. Drop one text file, no folder.');
  });

  it('clears a draft that was saved after the composer was closed, and stays put', async () => {
    await openDraft();
    write('example.com/docs');
    const answerSave = addSlowly();
    close();
    fireEvent.click(screen.getByRole('button', { name: /Flow metrics/ }));
    // Back in it before forge answers: the same draft cannot be added twice.
    press('n');
    expect(screen.getByRole('button', { name: 'Add artifact' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Flow metrics/ }));
    await answerSave();
    await screen.findByText('1 ticket');
    expect(row(/Flow metrics/)).toHaveAttribute('aria-pressed', 'true');
    press('n');
    expect(screen.getByLabelText('Content')).toHaveValue('');
  });

  it('keeps what was written while the last one was saved', async () => {
    await openDraft();
    write('example.com/docs');
    const answerSave = addSlowly();
    write('example.com/next');
    await answerSave();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add artifact' })).toBeEnabled());
    expect(screen.getByLabelText('Content')).toHaveValue('example.com/next');
    await toasted('Added. What you wrote since is not saved yet.');
  });

  it('says nothing of a draft that was emptied while it was saved', async () => {
    await openDraft();
    write('example.com/docs');
    const answerSave = addSlowly();
    write('');
    await answerSave();
    await waitFor(() => expect(row(/Runs and cost/)).toHaveClass('art-fresh'));
    await toasted('');
  });

  it('keeps what was written while a dropped file was read', async () => {
    await openDraft();
    let read: (text: string) => void = () => {};
    const file = new File([], 'notes.md');
    file.text = () => new Promise((done) => (read = done));
    drop(file);
    write('Typed meanwhile');
    await act(async () => read('# Dropped'));
    await toasted('Your draft already has text, so the file was left out.');
    expect(screen.getByLabelText('Content')).toHaveValue('Typed meanwhile');
  });

  it('is added once, however often ⌘ Enter is pressed during the save', async () => {
    await openDraft();
    write('example.com/docs');
    const answerSave = addSlowly();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Add artifact' })).toBeDisabled(),
    );
    const again = () =>
      fireEvent.keyDown(screen.getByLabelText('Content'), { key: 'Enter', metaKey: true });
    again();
    again();
    await answerSave();
    await screen.findByRole('region', { name: 'Runs and cost' });
    expect(writes()).toEqual(['POST /api/v1/artifacts']);
  });
});

it('puts the focus in the ticket search once, not on every render', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Flow metrics/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Attach to a ticket' }));
  expect(screen.getByLabelText('Find a ticket')).toHaveFocus();
  const done = screen.getByRole('button', { name: 'Done' });
  done.focus();
  fireEvent.click(screen.getByRole('button', { name: /GM-017/ }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /GM-017/ })).toHaveAttribute('aria-pressed', 'false'),
  );
  expect(done).toHaveFocus();
});

it.each<{ role: Role; writes: boolean; deletes: boolean }>([
  { role: 'viewer', writes: false, deletes: false },
  { role: 'member', writes: true, deletes: false },
  { role: 'admin', writes: true, deletes: true },
])('offers a $role only what their role can do', async ({ role, writes: canWrite, deletes }) => {
  cleanup();
  renderAs(role);
  const has = (name: RegExp) => screen.queryAllByRole('button', { name }).length > 0;
  fireEvent.click(await screen.findByRole('button', { name: /Flow metrics/ }));
  await screen.findByText('1 ticket');
  expect({
    add: has(/New artifact/),
    attach: has(/Attach to a ticket/),
    detach: has(/Detach from GM-017/),
    delete: has(/to delete/),
  }).toEqual({ add: canWrite, attach: canWrite, detach: canWrite, delete: deletes });

  // The keys do no more than the buttons.
  press('n');
  expect(screen.queryByLabelText('Content') !== null).toBe(canWrite);
  fireEvent.click(screen.getByRole('button', { name: /Runs and cost/ }));
  await screen.findByText('No tickets yet');
  press('Backspace');
  expect(screen.queryByRole('button', { name: 'Undo' }) !== null).toBe(deletes);
});

it('shows and finds a person by the name they go by, or their email', async () => {
  const mine = await screen.findByRole('button', { name: /Checkout board.*Noa/ });
  expect(mine).toHaveTextContent('Noa');
  expect(within(mine).getByTitle('noa@example.com')).toBeVisible();
  const search = screen.getByLabelText('Search artifacts');
  for (const value of ['noa', 'example.com']) {
    fireEvent.change(search, { target: { value } });
    await waitFor(() => expect(row(/Flow metrics/)).toBeNull());
    expect(row(/Checkout board/)).not.toBeNull();
  }
});
