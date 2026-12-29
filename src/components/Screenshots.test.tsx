import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ArtifactSummary, RunSummary } from '../api/types';
import { signedIn, screenshot } from '../test/helpers';
import { Screenshots } from './Screenshots';

const PNG: string = 'data:image/png;base64,iVBORw0KGgo=';
const build = (id: string, created: string): RunSummary => ({
  id,
  station: 'build',
  status: 'succeeded',
  attempt: 1,
  created,
});
const RUNS = [build('b1', '2026-12-08T10:00:00.000Z'), build('b2', '2026-12-08T12:00:00.000Z')];
const OLD = '2026-12-08T10:30:00.000Z';
const NEW = '2026-12-08T12:30:00.000Z';
const BEFORE = screenshot('before', { id: 'i1', created: NEW });
const AFTER = screenshot('after', { id: 'i2', created: NEW });
const EARLIER = screenshot('after', { id: 'i0', created: OLD });

/** What forge answers for an image, by its id: its content, or an error. Any other has a PNG. */
let contents: Record<string, string | Promise<Response>>;
const read = (): string[] =>
  vi.mocked(fetch).mock.calls.map(([url]) => /[^/]+$/.exec(String(url))![0]);

function show(artifacts: ArtifactSummary[]) {
  const client = signedIn();
  client.setDefaultOptions({ queries: { retry: false } });
  return render(
    <QueryClientProvider client={client}>
      <Screenshots artifacts={artifacts} runs={RUNS} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  contents = {};
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const id: string = /[^/]+$/.exec(url)![0];
      const content = contents[id] ?? PNG;
      return typeof content === 'string'
        ? Promise.resolve(new Response(JSON.stringify({ id, type: 'image', content })))
        : content;
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('shows a pair under its screen and size, each image with its own words', async () => {
  show([BEFORE, AFTER]);
  const pair = within(screen.getByRole('figure'));
  expect(await pair.findByRole('img', { name: 'Board, desktop, before' })).toHaveAttribute(
    'src',
    PNG,
  );
  expect(await pair.findByRole('img', { name: 'Board, desktop, after' })).toBeInTheDocument();
  expect(pair.getByText('Board, desktop')).toBeInTheDocument();
  expect(pair.getByText('Before')).toBeInTheDocument();
  expect(pair.getByText('After')).toBeInTheDocument();
});

it('shows an image without the other half alone, with no empty slot', async () => {
  show([AFTER]);
  expect(await screen.findAllByRole('img')).toHaveLength(1);
  expect(screen.getByText('After')).toBeInTheDocument();
  expect(screen.queryByText('Before')).toBeNull();
});

it('shows nothing when there are no images', () => {
  const { container } = show([{ ...AFTER, type: 'plan', image: undefined }]);
  expect(container).toBeEmptyDOMElement();
});

it('reads the images of earlier builds only once they are asked for', async () => {
  show([EARLIER, AFTER]);
  expect(screen.getByRole('region', { name: 'Build #2' })).toBeInTheDocument();
  await screen.findByRole('img');
  expect(read()).toEqual(['i2']);
  expect(screen.queryByRole('region', { name: 'Build #1' })).toBeNull();

  fireEvent.click(screen.getByText('Earlier builds'));
  const earlier = within(await screen.findByRole('region', { name: 'Build #1' }));
  expect(await earlier.findByRole('img', { name: 'Board, desktop, after' })).toBeInTheDocument();
  expect(read()).toEqual(['i2', 'i0']);
});

it('keeps its place while an image loads', async () => {
  contents.i2 = new Promise<Response>(() => {});
  show([BEFORE, AFTER]);
  await screen.findByRole('img', { name: 'Board, desktop, before' });
  expect(screen.getByRole('status', { name: 'Loading Board, desktop, after' })).toBeInTheDocument();
});

it('says why one image could not be read, and shows the rest', async () => {
  contents.i1 = Promise.resolve(
    new Response(JSON.stringify({ description: 'Forge is down' }), { status: 500 }),
  );
  show([BEFORE, AFTER]);
  expect(await screen.findByText(/Forge is down/)).toBeInTheDocument();
  expect(await screen.findAllByRole('img')).toHaveLength(1);
});

it.each(['https://example.com/board.png', 'data:image/svg+xml;base64,PHN2Zy8+'])(
  'loads nothing from %s',
  async (content) => {
    contents.i2 = content;
    const { container } = show([AFTER]);
    expect(await screen.findByText('This image cannot be shown')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  },
);

it('shows an image at full size on a click, and gives the focus back once closed', async () => {
  const user = userEvent.setup();
  show([BEFORE, AFTER]);
  const thumbnail = await screen.findByRole('button', { name: 'Board, desktop, after' });
  await user.click(thumbnail);
  const dialog = screen.getByRole('dialog', { name: 'Board, desktop, after' });
  expect(within(dialog).getByRole('img', { name: 'Board, desktop, after' })).toHaveAttribute(
    'src',
    PNG,
  );
  await user.click(within(dialog).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(thumbnail).toHaveFocus();
});
