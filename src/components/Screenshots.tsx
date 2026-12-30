import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import type { Screenshot, ScreenshotPair, ScreenshotSet } from '../lib/screenshots';
import { altOf, captionOf, screenshotsOf, srcOf } from '../lib/screenshots';
import type { Artifact, ArtifactSummary, RunSummary } from '../api/types';
import type { UseQueryResult } from '@tanstack/react-query';
import { useArtifact } from '../api/queries';
import { cx } from '../lib/format';
import { Dialog } from './Dialog';

type Toggle = [boolean, Dispatch<SetStateAction<boolean>>];

const hasAny = (sets: ScreenshotSet[]): boolean => sets.length > 0;
const STAGE_LABEL: Record<Screenshot['image']['stage'], string> = {
  before: 'Before',
  after: 'After',
};

export function Picture({
  content,
  alt,
  className,
}: {
  content: string;
  alt: string;
  className?: string;
}): ReactNode {
  const src: string | undefined = srcOf(content);
  if (!src) return <p className="text-muted text-body">This image cannot be shown</p>;

  return <img src={src} alt={alt} className={className} />;
}

function EnlargedShot({
  content,
  alt,
  onClose,
}: {
  content: string;
  alt: string;
  onClose: () => void;
}): ReactNode {
  return (
    <Dialog title={alt} onClose={onClose} className="w-fit max-w-[96vw]">
      <div className="min-h-0 overflow-auto p-4">
        <Picture
          content={content}
          alt={alt}
          className="mx-auto max-h-[calc(100dvh-7rem)] max-w-full object-contain"
        />
      </div>
    </Dialog>
  );
}

function Shot({ shot }: { shot: Screenshot }): ReactNode {
  const { data, error, isPending }: UseQueryResult<Artifact> = useArtifact(shot.id, shot.modified);
  const [open, setOpen]: Toggle = useState(false);
  const alt: string = altOf(shot.image);
  if (error) return <p className="text-bad text-body">{error.message}</p>;
  if (isPending)
    return (
      <span role="status" aria-label={`Loading ${alt}`} className="orbit-sk h-40 rounded-lg" />
    );

  if (!srcOf(data.content)) return <Picture content={data.content} alt={alt} />;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="border-line w-full cursor-zoom-in overflow-hidden rounded-lg border"
      >
        <Picture
          content={data.content}
          alt={alt}
          className="max-h-80 w-full object-contain object-top"
        />
      </button>
      {open && <EnlargedShot content={data.content} alt={alt} onClose={() => setOpen(false)} />}
    </>
  );
}

type Below = (pair: ScreenshotPair) => ReactNode;

function Pair({ pair, below }: { pair: ScreenshotPair; below?: Below }): ReactNode {
  const shots: Screenshot[] = [pair.before, pair.after].filter((shot) => !!shot);

  return (
    <figure className="grid grid-cols-1 gap-1.5">
      <figcaption className="text-body [overflow-wrap:anywhere]">{captionOf(pair)}</figcaption>
      <div className={cx('grid grid-cols-1 items-start gap-3', shots[1] && 'sm:grid-cols-2')}>
        {shots.map((shot) => (
          <div key={shot.id} className="grid min-w-0 grid-cols-1 gap-1">
            <span className="text-muted text-caption">{STAGE_LABEL[shot.image.stage]}</span>
            <Shot shot={shot} />
          </div>
        ))}
      </div>
      {below?.(pair)}
    </figure>
  );
}

function Shots({ set: { label, pairs }, below }: { set: ScreenshotSet; below?: Below }): ReactNode {
  return (
    <section aria-label={label} className="grid grid-cols-1 gap-3">
      <h3 className="label">{label}</h3>
      {pairs.map((pair) => (
        <Pair key={captionOf(pair)} pair={pair} below={below} />
      ))}
    </section>
  );
}

export function Screenshots({
  artifacts,
  runs,
  below,
}: {
  artifacts: ArtifactSummary[];
  runs: RunSummary[];
  /** Drawn under each pair of the newest build. */
  below?: Below;
}): ReactNode {
  const [isOpen, setIsOpen]: Toggle = useState(false);
  const [newest, ...earlier]: ScreenshotSet[] = screenshotsOf(artifacts, runs);
  if (!newest) return null;

  return (
    <div className="grid grid-cols-1 gap-4">
      <Shots set={newest} below={below} />
      {hasAny(earlier) && (
        <details onToggle={(e) => setIsOpen(e.currentTarget.open)}>
          <summary className="label hover:text-ink cursor-pointer select-none">
            Earlier builds
          </summary>
          {/* NOTE: only once it is open, as each image is up to 1 MB. */}
          {isOpen && (
            <div className="mt-3 grid grid-cols-1 gap-4">
              {earlier.map((set) => (
                <Shots key={set.label} set={set} />
              ))}
            </div>
          )}
        </details>
      )}
    </div>
  );
}
