import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { LostMotion } from '../lib/lostMotion';

/** No such page: the 0 of the 404 is a ring, and its agent drifted off. The way home brings it back. */
export function NotFound() {
  const root = useRef<HTMLDivElement>(null);
  const motion = useRef<LostMotion>(null);
  const [caught, setCaught] = useState(false);
  const name: string = caught ? 'Let it go' : 'Bring it back';

  // NOTE: lib/lostMotion places the ring, the trail and the agent, so before the first paint.
  useLayoutEffect(() => {
    if (!root.current) return;
    const lost = new LostMotion(root.current);
    motion.current = lost;
    lost.start();
    return () => lost.stop();
  }, []);
  useEffect(() => motion.current?.hold(caught), [caught]);

  return (
    <div
      ref={root}
      className="not-found relative flex flex-col items-center justify-center overflow-hidden pb-3 text-center"
    >
      <title>Page not found</title>
      <div aria-hidden="true" className="sign-in-dots pointer-events-none absolute inset-0" />
      <div className="not-found-space relative shrink-0">
        <div className="not-found-scene absolute top-0 left-0 h-[300px] w-[640px] origin-top-left">
          <svg
            viewBox="0 0 640 300"
            role="img"
            aria-label="404"
            className="absolute inset-0 overflow-visible"
          >
            <g fill="var(--four)" textAnchor="middle" fontSize="236" fontWeight="600">
              <text x="138" y="264">
                4
              </text>
              <text x="502" y="264">
                4
              </text>
            </g>
            <path
              data-ring
              fill="none"
              stroke="var(--ring)"
              strokeWidth="2"
              strokeDasharray="5 6"
              strokeLinecap="round"
            />
            <path
              data-trail
              fill="none"
              stroke="var(--color-claude)"
              strokeWidth="2.4"
              strokeDasharray=".1 7"
              strokeLinecap="round"
            />
          </svg>
          <button
            data-agent
            type="button"
            title={name}
            aria-label={name}
            onClick={() => setCaught(!caught)}
            className="absolute top-0 left-0 -mt-[26px] -ml-[26px] size-[52px] rounded-full"
          >
            <span className="sign-in-skin absolute inset-0" />
            <span
              data-eyes
              className="absolute inset-0 flex items-center justify-center gap-[12.5px] pt-[5px]"
            >
              <span className="sign-in-eye" />
              <span className="sign-in-eye" />
            </span>
          </button>
        </div>
      </div>
      <div className="not-found-words relative flex flex-col items-center px-5 pt-[30px]">
        <h1 className="text-[32px] leading-[1.15] font-[600] tracking-[-.03em]">Oh no…</h1>
        <p className="text-muted mt-2 text-[15px] leading-normal text-balance">
          This page drifted out of orbit.
        </p>
        <Link
          to="/"
          data-home
          className="group bg-ink text-bg mt-6 inline-flex h-9 items-center gap-2 rounded-[7px] pr-[15px] pl-3 text-[13.5px] font-medium transition-opacity duration-150 hover:opacity-[.84]"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            aria-hidden="true"
            className="transition-transform duration-250 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover:-translate-x-0.5 motion-reduce:transition-none"
          >
            <path
              d="M13 8H3M7 4 3 8l4 4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Back to the board
        </Link>
      </div>
    </div>
  );
}
