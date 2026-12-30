import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { screenshot, signedIn, type Within } from '../test/helpers';
import type { ArtifactSummary, RunSummary } from '../api/types';
import type { RenderResult } from '@testing-library/react';
import { Screenshots } from './Screenshots';

describe('Screenshots', () => {
  const PNG: string = 'data:image/png;base64,iVBORw0KGgo=';
  let contents: Record<string, string | Promise<Response>>;
  let earlier: ArtifactSummary;
  let before: ArtifactSummary;
  let after: ArtifactSummary;
  let runs: RunSummary[];

  const isString = (value: unknown): value is string => typeof value === 'string';
  const idIn = (url: string): string => url.slice(url.lastIndexOf('/') + 1);
  const read = (): string[] => vi.mocked(fetch).mock.calls.map(([url]) => idIn(String(url)));
  const build = (created: string): RunSummary => ({
    id: crypto.randomUUID(),
    station: 'build',
    status: 'succeeded',
    attempt: 1,
    created,
  });

  // NOTE: an image is a PNG unless its test says what forge answers for it.
  const answer = (url: string): Promise<Response> => {
    const id: string = idIn(url);
    const content: string | Promise<Response> = contents[id] ?? PNG;
    const response: Promise<Response> = isString(content)
      ? Promise.resolve(new Response(JSON.stringify({ id, type: 'image', content })))
      : content;

    return response;
  };

  const show = (artifacts: ArtifactSummary[]): RenderResult => {
    const client: QueryClient = signedIn();
    client.setDefaultOptions({ queries: { retry: false } });
    const shown: RenderResult = render(
      <QueryClientProvider client={client}>
        <Screenshots artifacts={artifacts} runs={runs} />
      </QueryClientProvider>,
    );

    return shown;
  };

  beforeEach(() => {
    contents = {};
    runs = [build('2026-12-08T10:00:00.000Z'), build('2026-12-08T12:00:00.000Z')];
    earlier = screenshot('after', { created: '2026-12-08T10:30:00.000Z' });
    before = screenshot('before', { created: '2026-12-08T12:30:00.000Z' });
    after = screenshot('after', { created: '2026-12-08T12:30:00.000Z' });
    vi.stubGlobal('fetch', vi.fn(answer));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows a pair under its screen and size, each image with its own words', async () => {
    show([before, after]);
    const pair: Within = within(screen.getByRole('figure'));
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
    show([after]);
    expect(await screen.findAllByRole('img')).toHaveLength(1);
    expect(screen.getByText('After')).toBeInTheDocument();
    expect(screen.queryByText('Before')).toBeNull();
  });

  it('shows nothing when there are no images', () => {
    const { container }: RenderResult = show([{ ...after, type: 'plan', image: undefined }]);
    expect(container).toBeEmptyDOMElement();
  });

  it('reads the images of earlier builds only once they are asked for', async () => {
    show([earlier, after]);
    expect(screen.getByRole('region', { name: 'Build #2' })).toBeInTheDocument();
    await screen.findByRole('img');
    expect(read()).toEqual([after.id]);
    expect(screen.queryByRole('region', { name: 'Build #1' })).toBeNull();

    fireEvent.click(screen.getByText('Earlier builds'));
    const old: Within = within(await screen.findByRole('region', { name: 'Build #1' }));
    expect(await old.findByRole('img', { name: 'Board, desktop, after' })).toBeInTheDocument();
    expect(read()).toEqual([after.id, earlier.id]);
  });

  it('draws what it is given under each pair of the newest build only', async () => {
    render(
      <QueryClientProvider client={signedIn()}>
        <Screenshots
          artifacts={[earlier, before, after]}
          runs={runs}
          below={({ screen: of }) => <p>Under {of}</p>}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText('Earlier builds'));
    const old: Within = within(await screen.findByRole('region', { name: 'Build #1' }));
    expect(old.queryByText('Under Board')).toBeNull();
    const newest: Within = within(screen.getByRole('region', { name: 'Build #2' }));
    expect(newest.getAllByText('Under Board')).toHaveLength(1);
  });

  it('keeps its place while an image loads', async () => {
    contents[after.id] = new Promise<Response>(() => {});
    show([before, after]);
    await screen.findByRole('img', { name: 'Board, desktop, before' });
    expect(
      screen.getByRole('status', { name: 'Loading Board, desktop, after' }),
    ).toBeInTheDocument();
  });

  it('says why one image could not be read, and shows the rest', async () => {
    contents[before.id] = Promise.resolve(
      new Response(JSON.stringify({ description: 'Forge is down' }), { status: 500 }),
    );
    show([before, after]);
    expect(await screen.findByText(/Forge is down/)).toBeInTheDocument();
    expect(await screen.findAllByRole('img')).toHaveLength(1);
  });

  it.each([
    { name: 'a web address', content: 'https://example.com/board.png' },
    { name: 'an SVG', content: 'data:image/svg+xml;base64,PHN2Zy8+' },
  ])('loads nothing from $name', async ({ content }) => {
    contents[after.id] = content;
    show([after]);
    expect(await screen.findByText('This image cannot be shown')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows an image at full size on a click, and gives the focus back once closed', async () => {
    const user: UserEvent = userEvent.setup();
    show([before, after]);
    const thumbnail: HTMLElement = await screen.findByRole('button', {
      name: 'Board, desktop, after',
    });
    await user.click(thumbnail);
    const dialog: HTMLElement = screen.getByRole('dialog', { name: 'Board, desktop, after' });
    expect(within(dialog).getByRole('img', { name: 'Board, desktop, after' })).toHaveAttribute(
      'src',
      PNG,
    );
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(thumbnail).toHaveFocus();
  });
});
