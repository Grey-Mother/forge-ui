import type { ArtifactImage, ArtifactSummary, RunSummary } from '../api/types';
import { STATION_LABEL } from './pipeline';
import { SHOWN_IMAGE } from './constants';

export type Screenshot = ArtifactSummary & { image: ArtifactImage };

export interface ScreenshotPair {
  screen: string;
  size: ArtifactImage['size'];
  before?: Screenshot;
  after?: Screenshot;
}

export interface ScreenshotSet {
  label: string;
  pairs: ScreenshotPair[];
}

export const isScreenshot = (artifact: ArtifactSummary): artifact is Screenshot =>
  artifact.type === 'image' && !!artifact.image;
const isBuild = ({ station }: RunSummary): boolean => station === 'build';
const isBeforeAnyBuild = (at: number): boolean => at < 0;
const hasSeveral = (builds: RunSummary[]): boolean => builds.length > 1;
export const timeOf = ({ created }: { created: string }): number => Date.parse(created);
const isLater = (shot: Screenshot, kept: Screenshot): boolean => timeOf(shot) >= timeOf(kept);

export const captionOf = ({ screen, size }: Pick<ArtifactImage, 'screen' | 'size'>): string =>
  `${screen}, ${size}`;
export const altOf = (image: ArtifactImage): string => `${captionOf(image)}, ${image.stage}`;

// NOTE: nothing for any other content, so that no other host is ever called.
export const srcOf = (content: string): string | undefined =>
  SHOWN_IMAGE.test(content) ? content : undefined;

// NOTE: by screen and then size, so that the sizes of a screen stay together.
function pairsOf(images: Screenshot[]): ScreenshotPair[] {
  const screens: Map<string, Map<string, ScreenshotPair>> = new Map();
  for (const shot of images) {
    const { screen, size, stage }: ArtifactImage = shot.image;
    const sizes: Map<string, ScreenshotPair> = screens.get(screen) ?? new Map();
    const pair: ScreenshotPair = sizes.get(size) ?? { screen, size };
    const kept: Screenshot | undefined = pair[stage];
    sizes.set(size, !kept || isLater(shot, kept) ? { ...pair, [stage]: shot } : pair);
    screens.set(screen, sizes);
  }

  const pairs: ScreenshotPair[] = [...screens.values()].flatMap((sizes) => [...sizes.values()]);

  return pairs;
}

function labelOf(at: number, builds: RunSummary[]): string {
  if (isBeforeAnyBuild(at)) return 'Before any build';
  const label: string = hasSeveral(builds)
    ? `${STATION_LABEL.build} #${at + 1}`
    : STATION_LABEL.build;

  return label;
}

// NOTE: forge does not say which run made an image, so it goes to the latest build before it.
export function screenshotsOf(artifacts: ArtifactSummary[], runs: RunSummary[]): ScreenshotSet[] {
  const builds: RunSummary[] = runs.filter(isBuild);
  const byBuild: Map<number, Screenshot[]> = new Map();
  for (const shot of artifacts.filter(isScreenshot)) {
    const at: number = builds.findLastIndex((run) => timeOf(run) <= timeOf(shot));
    byBuild.set(at, [...(byBuild.get(at) ?? []), shot]);
  }

  const sets: ScreenshotSet[] = [...byBuild]
    .sort(([a], [b]) => b - a)
    .map(([at, images]) => ({ label: labelOf(at, builds), pairs: pairsOf(images) }));

  return sets;
}
