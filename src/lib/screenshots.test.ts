import type { ArtifactImage, ArtifactSummary, RunSummary, Station } from '../api/types';
import { altOf, screenshotsOf, srcOf } from './screenshots';
import type { ScreenshotPair } from './screenshots';
import { describe, expect, it } from 'vitest';

describe('screenshots', () => {
  const minute = (m: number): string => new Date(Date.UTC(2026, 11, 20, 10, m)).toISOString();
  const run = (station: Station, at: number): RunSummary => ({
    id: crypto.randomUUID(),
    station,
    status: 'succeeded',
    attempt: 1,
    created: minute(at),
  });

  // NOTE: an id that says what the image shows and when, so that a failed test can be read.
  const shot = (
    image: ArtifactImage,
    at: number,
    id: string = `${image.screen} ${image.size} ${image.stage} ${at}`,
  ): ArtifactSummary => ({
    id,
    type: 'image',
    name: id,
    image,
    user_id: '*',
    created: minute(at),
    modified: minute(at),
  });

  const plan: ArtifactSummary = {
    id: crypto.randomUUID(),
    type: 'plan',
    name: 'Plan',
    user_id: '*',
    created: minute(1),
    modified: minute(1),
  };

  const idsOf = ({ before, after }: ScreenshotPair): string =>
    `${before?.id ?? '-'} | ${after?.id ?? '-'}`;
  const read = (artifacts: ArtifactSummary[], runs: RunSummary[]): string[][] =>
    screenshotsOf(artifacts, runs).map(({ label, pairs }) => [label, ...pairs.map(idsOf)]);
  const BUILD: RunSummary[] = [run('plan', 0), run('build', 10), run('review', 20)];

  describe('pairs', () => {
    it.each([
      {
        name: 'the same screen and size',
        shots: [
          shot({ screen: 'Board', size: 'desktop', stage: 'before' }, 11),
          shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 12),
        ],
        pairs: ['Board desktop before 11 | Board desktop after 12'],
      },
      {
        name: 'not another size',
        shots: [
          shot({ screen: 'Board', size: 'desktop', stage: 'before' }, 11),
          shot({ screen: 'Board', size: 'mobile', stage: 'after' }, 12),
        ],
        pairs: ['Board desktop before 11 | -', '- | Board mobile after 12'],
      },
      {
        name: 'not another screen',
        shots: [
          shot({ screen: 'Board', size: 'desktop', stage: 'before' }, 11),
          shot({ screen: 'Home', size: 'desktop', stage: 'after' }, 12),
        ],
        pairs: ['Board desktop before 11 | -', '- | Home desktop after 12'],
      },
      {
        name: 'the later image of a repeat',
        shots: [
          shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 12),
          shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 11),
        ],
        pairs: ['- | Board desktop after 12'],
      },
      {
        name: 'the last attached of two images made at once',
        shots: [
          shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 11, 'one'),
          shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 11, 'two'),
        ],
        pairs: ['- | two'],
      },
      {
        name: 'the sizes of a screen side by side, in the order the screens were attached',
        shots: [
          shot({ screen: 'Home', size: 'desktop', stage: 'after' }, 11),
          shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 11),
          shot({ screen: 'Home', size: 'mobile', stage: 'after' }, 11),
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
      const shots: ArtifactSummary[] = [
        shot({ screen: 'Board', size: 'desktop', stage: 'before' }, 11),
        shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 31),
      ];
      expect(read(shots, [...BUILD, run('build', 30)])).toEqual([
        ['Build #2', '- | Board desktop after 31'],
        ['Build #1', 'Board desktop before 11 | -'],
      ]);
    });

    it('have the image made in the moment they were', () => {
      expect(read([shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 10)], BUILD)).toEqual(
        [['Build', '- | Board desktop after 10']],
      );
    });

    it('keep their number when an older one made no image', () => {
      expect(
        read(
          [shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 31)],
          [...BUILD, run('build', 30)],
        ),
      ).toEqual([['Build #2', '- | Board desktop after 31']]);
    });

    it('come before the images made before any of them', () => {
      const shots: ArtifactSummary[] = [
        shot({ screen: 'Board', size: 'desktop', stage: 'before' }, 5),
        shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 11),
      ];
      expect(read(shots, BUILD)).toEqual([
        ['Build', '- | Board desktop after 11'],
        ['Before any build', 'Board desktop before 5 | -'],
      ]);
    });

    it('can be none, and so can the images', () => {
      expect(read([shot({ screen: 'Board', size: 'desktop', stage: 'after' }, 11)], [])).toEqual([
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
    { content: 'data:image/png;base64,AA==', src: 'data:image/png;base64,AA==' },
    { content: 'data:image/jpeg;base64,AA==', src: 'data:image/jpeg;base64,AA==' },
    { content: 'data:image/webp;base64,AA==', src: 'data:image/webp;base64,AA==' },
    { content: 'data:image/svg+xml;base64,AA==', src: undefined },
    { content: 'data:image/gif;base64,AA==', src: undefined },
    { content: 'data:image/png,AA', src: undefined },
    { content: 'https://example.com/board.png', src: undefined },
    { content: ' data:image/png;base64,AA==', src: undefined },
  ])('shows $content from $src', ({ content, src }) => {
    expect(srcOf(content)).toBe(src);
  });
});
