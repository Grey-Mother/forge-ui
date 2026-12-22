import type { cabinet } from '@lucasmarkes/hairline';
import { useEffect, useRef } from 'react';

/**
 * A Hairline line figure that answers the pointer; decoration, so hidden from screen readers.
 * Not the package's own React components: importing one of those bundles all thirty-three figures.
 */
export function Figure({
  draw,
  theme,
  className,
}: {
  draw: typeof cabinet;
  theme?: 'light' | 'dark';
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const figure = draw(ref.current!, { theme });
    return () => figure.destroy();
  }, [draw, theme]);
  return <div ref={ref} aria-hidden="true" className={className} />;
}
