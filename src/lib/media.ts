import { useCallback, useSyncExternalStore } from 'react';
import { scaleQuery } from './scale';

/** Whether a media query matches now, and again whenever that changes. */
export function useMedia(unscaled: string): boolean {
  const query: string = scaleQuery(unscaled);
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media: MediaQueryList = matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    [query],
  );

  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}

export const isStill = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
