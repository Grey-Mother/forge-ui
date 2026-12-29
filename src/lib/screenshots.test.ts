import { describe, expect, it } from 'vitest';
import type { ArtifactImage, ArtifactSummary, RunSummary, Station } from '../api/types';
import { altOf, screenshotsOf, srcOf } from './screenshots';

const minute = (m: number): string => new Date(Date.UTC(2026, 11, 20, 10, m)).toISOString();
const run = (station: Station, at: number): RunSummary => ({
  id: `${station}-${at}`,
  station,
  status: 'succeeded',
  attempt: 1,
  created: minute(at),
});
/** An image by what it shows, as in `Board desktop after`, made at a minute. */
const shot = (shows: string, at: number, id: string = `${shows} ${at}`): ArtifactSummary => {
  const [screen, size, stage] = shows.split(' ') as [
    string,
    ArtifactImage['size'],
    ArtifactImage['stage'],
  ];
  return {
    id,
    type: 'image',
    name: shows,
    image: { screen, size, stage },
    user_id: '*',
    created: minute(at),
    modified: minute(at),
  };
};
const plan: ArtifactSummary = {
  id: 'plan',
  type: 'plan',
  name: 'Plan',
  user_id: '*',
  created: minute(1),
  modified: minute(1),
};
/** Each set's label, then its pairs by the ids of their images. */
const read = (artifacts: ArtifactSummary[], runs: RunSummary[]) =>
  screenshotsOf(artifacts, runs).map(({ label, pairs }) => [
    label,
    ...pairs.map((p) => `${p.before?.id ?? '-'} | ${p.after?.id ?? '-'}`),
  ]);

const BUILD = [run('plan', 0), run('build', 10), run('review', 20)];

describe('pairs', () => {
  it.each([
    {
      name: 'the same screen and size',
      shots: [shot('Board desktop before', 11), shot('Board desktop after', 12)],
      pairs: ['Board desktop before 11 | Board desktop after 12'],
    },
    {
      name: 'not another size',
      shots: [shot('Board desktop before', 11), shot('Board mobile after', 12)],
      pairs: ['Board desktop before 11 | -', '- | Board mobile after 12'],
    },
    {
      name: 'not another screen',
      shots: [shot('Board desktop before', 11), shot('Home desktop after', 12)],
      pairs: ['Board desktop before 11 | -', '- | Home desktop after 12'],
    },
    {
      name: 'the later image of a repeat',
      shots: [shot('Board desktop after', 12), shot('Board desktop after', 11)],
      pairs: ['- | Board desktop after 12'],
    },
    {
      name: 'the last attached of two images made at once',
      shots: [shot('Board desktop after', 11, 'one'), shot('Board desktop after', 11, 'two')],
      pairs: ['- | two'],
    },
    {
      name: 'the sizes of a screen side by side, in the order the screens were attached',
      shots: [
        shot('Home desktop after', 11),
        shot('Board desktop after', 11),
        shot('Home mobile after', 11),
      ],
      pairs: [
        '- | Home desktop after 11',
        '- | Home mobile after 11',
        '- | Board desktop after 11',
      ],
    },
  ])('has $name', ({ shots, pairs }) => {
    expect(read(shots, BUILD)).toEqual([['Build', ...pairs]]);
  });
});

describe('builds', () => {
  it('come newest first, numbered, with no pair across two of them', () => {
    const shots = [shot('Board desktop before', 11), shot('Board desktop after', 31)];
    expect(read(shots, [...BUILD, run('build', 30)])).toEqual([
      ['Build #2', '- | Board desktop after 31'],
      ['Build #1', 'Board desktop before 11 | -'],
    ]);
  });

  it('have the image made in the moment they were', () => {
    expect(read([shot('Board desktop after', 10)], BUILD)).toEqual([
      ['Build', '- | Board desktop after 10'],
    ]);
  });

  it('keep their number when an older one made no image', () => {
    expect(read([shot('Board desktop after', 31)], [...BUILD, run('build', 30)])).toEqual([
      ['Build #2', '- | Board desktop after 31'],
    ]);
  });

  it('come before the images made before any of them', () => {
    const shots = [shot('Board desktop before', 5), shot('Board desktop after', 11)];
    expect(read(shots, BUILD)).toEqual([
      ['Build', '- | Board desktop after 11'],
      ['Before any build', 'Board desktop before 5 | -'],
    ]);
  });

  it('can be none, and so can the images', () => {
    expect(read([shot('Board desktop after', 11)], [])).toEqual([
      ['Before any build', '- | Board desktop after 11'],
    ]);
    expect(read([plan], BUILD)).toEqual([]);
    expect(read([], [])).toEqual([]);
  });
});

it('says what an image shows', () => {
  expect(altOf({ stage: 'before', screen: 'Board', size: 'desktop' })).toBe(
    'Board, desktop, before',
  );
});

it.each([
  ['data:image/png;base64,AA==', true],
  ['data:image/jpeg;base64,AA==', true],
  ['data:image/webp;base64,AA==', true],
  ['data:image/svg+xml;base64,AA==', false],
  ['data:image/gif;base64,AA==', false],
  ['data:image/png,AA', false],
  ['https://example.com/board.png', false],
  [' data:image/png;base64,AA==', false],
])('shows an image from %s: %s', (content, isShown) => {
  expect(srcOf(content)).toBe(isShown ? content : undefined);
});
