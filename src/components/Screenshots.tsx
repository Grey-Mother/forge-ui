import { useState } from 'react';
import { useArtifact } from '../api/queries';
import type { ArtifactSummary, RunSummary } from '../api/types';
import { cx } from '../lib/format';
import { altOf, captionOf, screenshotsOf, srcOf } from '../lib/screenshots';
import type { Screenshot, ScreenshotPair, ScreenshotSet } from '../lib/screenshots';
import { Dialog } from './Dialog';

const STAGE_LABEL: Record<Screenshot['image']['stage'], string> = {
  before: 'Before',
  after: 'After',
};

/** An image from its data URL, or that it cannot be shown. */
export function Picture({
  content,
  alt,
  className,
}: {
  content: string;
  alt: string;
  className?: string;
}) {
  const src: string | undefined = srcOf(content);
  if (!src) return <p className="text-muted text-body">This image cannot be shown</p>;
  return <img src={src} alt={alt} className={className} />;
}

/** One image, read when shown. A click shows it at up to the window's size. */
function Shot({ shot }: { shot: Screenshot }) {
  const { data, error, isPending } = useArtifact(shot.id, shot.modified);
  const [open, setOpen] = useState(false);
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
      {open && (
        <Dialog title={alt} onClose={() => setOpen(false)} className="w-fit max-w-[96vw]">
          <div className="min-h-0 overflow-auto p-4">
            <Picture
              content={data.content}
              alt={alt}
              className="mx-auto max-h-[calc(100dvh-7rem)] max-w-full object-contain"
            />
          </div>
        </Dialog>
      )}
    </>
  );
}

function Pair({ pair }: { pair: ScreenshotPair }) {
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
    </figure>
  );
}

function Shots({ set: { label, pairs } }: { set: ScreenshotSet }) {
  return (
    <section aria-label={label} className="grid grid-cols-1 gap-3">
      <h3 className="label">{label}</h3>
      {pairs.map((pair) => (
        <Pair key={captionOf(pair)} pair={pair} />
      ))}
    </section>
  );
}

/** What the screens of a ticket looked like before and after each build, the newest build first. */
export function Screenshots({
  artifacts,
  runs,
}: {
  artifacts: ArtifactSummary[];
  runs: RunSummary[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [newest, ...earlier] = screenshotsOf(artifacts, runs);
  if (!newest) return null;
  return (
    <div className="grid grid-cols-1 gap-4">
      <Shots set={newest} />
      {earlier.length > 0 && (
        <details onToggle={(e) => setIsOpen(e.currentTarget.open)}>
          <summary className="label hover:text-ink cursor-pointer select-none">
            Earlier builds
          </summary>
          {/* Only once it is open, as each image is up to 1 MB. */}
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
