import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { signedIn } from '../test/helpers';
import { CommentMode } from './CommentMode';
import { Dialog } from './Dialog';

/** On its own, as in the app: opening a dialog does not draw comment mode again. */
function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <Dialog title="Edit" onClose={() => setOpen(false)}>
          <p>Inside</p>
        </Dialog>
      )}
    </>
  );
}

const fetchMock = vi.fn<typeof fetch>();
const pin = () => screen.getByRole('button', { name: /^Claude/ });
const write = (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value } });
  return field;
};
const send = (label: string, value: string) =>
  fireEvent.keyDown(write(label, value), { key: 'Enter' });
/** Leaves a comment on an element, and opens its thread. */
const commentOn = async (el: Element) => {
  fireEvent.keyDown(document.body, { code: 'KeyC' });
  fireEvent.click(el);
  send('Comment for Claude', 'Bigger');
  await waitFor(() => expect(screen.queryByLabelText('Comment for Claude')).toBeNull());
  fireEvent.click(pin());
};
/** Claude's answer, as the dev server's socket brings it. */
const answer = (note: string) => {
  const [, init] = fetchMock.mock.calls[0]!;
  const { id }: { id: string } = JSON.parse(String(init?.body));
  act(() => void dispatchEvent(new CustomEvent('comment:done', { detail: { id, note } })));
};

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation(async () => new Response('{"listening":true}'));
  render(
    <QueryClientProvider client={signedIn()}>
      <Page />
      <CommentMode />
    </QueryClientProvider>,
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

it('shows Claude at work until every message has its answer', async () => {
  await commentOn(screen.getByText('Open'));
  send('Reply to Claude', 'And blue');
  await waitFor(() => expect(screen.getByLabelText('Reply to Claude')).toHaveValue(''));
  answer('Made it bigger');
  expect(screen.getByText('Made it bigger')).toBeInTheDocument();
  expect(screen.getByText('Working…')).toBeInTheDocument();
  answer('Made it blue');
  expect(screen.queryByText('Working…')).toBeNull();
});

it('shows Claude at work on a reply that follows an answer too many', async () => {
  await commentOn(screen.getByText('Open'));
  answer('Went quiet');
  answer('Made it bigger after all');
  send('Reply to Claude', 'And blue');
  await waitFor(() => expect(screen.getByLabelText('Reply to Claude')).toHaveValue(''));
  expect(screen.getByText('Working…')).toBeInTheDocument();
});

it('counts an answer that beats the reply it is for', async () => {
  await commentOn(screen.getByText('Open'));
  answer('Made it bigger');
  let took: (response: Response) => void = () => {};
  fetchMock.mockReturnValueOnce(new Promise((resolve) => (took = resolve)));
  send('Reply to Claude', 'And blue');
  answer('The claude command was not found');
  await act(async () => took(new Response('{"listening":true}')));
  await waitFor(() => expect(screen.getByLabelText('Reply to Claude')).toHaveValue(''));
  expect(screen.queryByText('Working…')).toBeNull();
});

it('takes a reply that was not sent off the pin, and keeps its text', async () => {
  await commentOn(screen.getByText('Open'));
  answer('Made it bigger');
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  send('Reply to Claude', 'And blue');
  await waitFor(() => expect(screen.queryByText('Working…')).toBeNull());
  expect(screen.getByLabelText('Reply to Claude')).toHaveValue('And blue');
});

it('keeps a pin, and the reply being written, when the dialog it was made in closes', async () => {
  fireEvent.click(screen.getByText('Open'));
  await commentOn(screen.getByText('Inside'));
  const dialog = screen.getByRole('dialog', { name: 'Edit' });
  expect(dialog).toContainElement(pin());
  write('Reply to Claude', 'Not sent yet');
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]!);
  await waitFor(() => expect(pin()).toBeInTheDocument());
  expect(screen.queryByText('Inside')).toBeNull();
  expect(screen.getByLabelText('Reply to Claude')).toHaveValue('Not sent yet');
});

it('brings a pin into a dialog that opens over it, and back', async () => {
  await commentOn(screen.getByText('Open'));
  write('Reply to Claude', 'Not sent yet');
  fireEvent.click(screen.getByText('Open'));
  const dialog = screen.getByRole('dialog', { name: 'Edit' });
  await waitFor(() => expect(dialog).toContainElement(pin()));
  answer('Made it bigger');
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]!);
  await waitFor(() => expect(pin()).toBeInTheDocument());
  expect(screen.getByLabelText('Reply to Claude')).toHaveValue('Not sent yet');
});
