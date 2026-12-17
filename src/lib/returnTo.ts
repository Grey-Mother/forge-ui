// Forge sends people back to the app's front page after a sign-in. Where they were going is kept in
// this tab until then.
const KEY = 'return-to';
const HOME = '/';

export const keepPlace = (path: string): void => {
  // NOTE: a failed try lands on the front page, which must not replace where they were going.
  if (path !== HOME) sessionStorage.setItem(KEY, path);
};

/** Where the person was going before they signed in, once. */
export function takePlace(): string | undefined {
  const path: string | null = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  // NOTE: "//host" is another site to a browser.
  const isHere: boolean = !!path && /^\/(?![/\\])/.test(path);

  return isHere && path ? path : undefined;
}
