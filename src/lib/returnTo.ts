// NOTE: forge sends people back to the front page, so this tab keeps where they were going.
const KEY = 'return-to';
const HOME = '/';

export const isHome = (path: string): boolean => path === HOME;

export const keepPlace = (path: string): void => {
  // NOTE: a failed try lands on the front page, which must not replace where they were going.
  if (!isHome(path)) sessionStorage.setItem(KEY, path);
};

/** Where the person was going before they signed in, once. */
export function takePlace(): string | undefined {
  const path: string | null = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  // NOTE: "//host" is another site to a browser.
  const isHere: boolean = !!path && /^\/(?![/\\])/.test(path);
  const place: string | undefined = isHere && path ? path : undefined;

  return place;
}
