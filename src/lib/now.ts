import { useEffect, useState } from 'react';

/** The time, read anew every `ms`, so what counts from it moves while nothing else does. */
export function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);

  return now;
}
