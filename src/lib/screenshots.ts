import type { ArtifactImage, ArtifactSummary, RunSummary } from '../api/types';
import { STATION_LABEL } from './pipeline';

/** An artifact that is an image, with what it shows. */
export type Screenshot = ArtifactSummary & { image: ArtifactImage };

/** A screen in one size, as one build showed it. One of the two can be missing. */
export interface ScreenshotPair {
  screen: string;
  size: ArtifactImage['size'];
  before?: Screenshot;
  after?: Screenshot;
}

/** The images of one build, or the ones made before any. */
export interface ScreenshotSet {
  /** `Build`, or `Build #2` once the ticket has more than one. */
  label: string;
  pairs: ScreenshotPair[];
}

export const isScreenshot = (artifact: ArtifactSummary): artifact is Screenshot =>
  artifact.type === 'image' && !!artifact.image;

/** What a pair shows, in words: `Board, desktop`. */
export const captionOf = ({ screen, size }: Pick<ArtifactImage, 'screen' | 'size'>): string =>
  `${screen}, ${size}`;

/** What an image shows, in words: `Board, desktop, before`. */
export const altOf = (image: ArtifactImage): string => `${captionOf(image)}, ${image.stage}`;

const IMAGE_CONTENT = /^data:image\/(png|jpeg|webp);base64,/;

/** The address an image can be shown from. Nothing for any other content, so no other host is called. */
export const srcOf = (content: string): string | undefined =>
  IMAGE_CONTENT.test(content) ? content : undefined;

const timeOf = ({ created }: { created: string }): number => Date.parse(created);

/** Two images of the same screen and size are a pair; of a repeat, the later one is kept. */
function pairsOf(images: Screenshot[]): ScreenshotPair[] {
  const screens = new Map<string, Map<string, ScreenshotPair>>();
  for (const shot of images) {
    const { screen, size, stage } = shot.image;
    const sizes = screens.get(screen) ?? new Map<string, ScreenshotPair>();
    const pair: ScreenshotPair = sizes.get(size) ?? { screen, size };
    const kept: Screenshot | undefined = pair[stage];
    const isLater: boolean = !kept || timeOf(shot) >= timeOf(kept);
    sizes.set(size, isLater ? { ...pair, [stage]: shot } : pair);
    screens.set(screen, sizes);
  }
  return [...screens.values()].flatMap((sizes) => [...sizes.values()]);
}

/**
 * A ticket's images by the build that made them, the newest build first. Forge does not say which
 * run an image is of: it is of the latest build that was there when the image was made.
 */
export function screenshotsOf(artifacts: ArtifactSummary[], runs: RunSummary[]): ScreenshotSet[] {
  const builds: RunSummary[] = runs.filter(({ station }) => station === 'build');
  const byBuild = new Map<number, Screenshot[]>();
  for (const shot of artifacts.filter(isScreenshot)) {
    // NOTE: -1 for an image from before any build, so that set is the last one.
    const at: number = builds.findLastIndex((run) => timeOf(run) <= timeOf(shot));
    byBuild.set(at, [...(byBuild.get(at) ?? []), shot]);
  }
  const labelOf = (at: number): string => {
    if (at < 0) return 'Before any build';
    return builds.length > 1 ? `${STATION_LABEL.build} #${at + 1}` : STATION_LABEL.build;
  };
  return [...byBuild]
    .sort(([a], [b]) => b - a)
    .map(([at, images]) => ({ label: labelOf(at), pairs: pairsOf(images) }));
}
