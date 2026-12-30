// NOTE: forge refuses a longer list.
export const WAITS_FOR_MAX: number = 20;
export const FOUND_MAX: number = 8;
// NOTE: lower is higher in the list of tickets found.
export const FOUND_PLACE: Record<'named' | 'open' | 'over', number> = {
  named: 0,
  open: 1,
  over: 2,
};
// NOTE: the images forge takes. An SVG is not one, as it can hold scripts.
export const SHOWN_IMAGE: RegExp = /^data:image\/(png|jpeg|webp);base64,/;

export const NETWORK_NOTE: string =
  'Agents reach public HTTPS only. A server on a private address also needs a rule in the agent chart’s networkPolicy.extraEgress.';

export const WORDLESS_NOTE: string = 'Write the comment or delete it.';
export const SMALL_BUTTON: string = 'tk-btn h-7 px-[9px] text-[12.5px]';
export const PRIVATE_SUFFIXES: string[] = ['.svc', '.internal', '.local', '.localhost'];
export const IPV4: RegExp = /^\d+(\.\d+){3}$/;
// NOTE: loopback, the private ranges, link-local and carrier-grade NAT.
export const PRIVATE_IPV4: RegExp =
  /^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;

export const PRIVATE_IPV6: RegExp = /^\[(::1?\]|::ffff:|f[cd]|fe[89ab])/;

// NOTE: a run's last batch of events can arrive just after its end.
export const RUN_LOG_SETTLE_MS: number = 30_000;
// NOTE: forge answers only what is new, and only a log on screen asks.
export const RUN_LOG_POLL_MS: number = 1000;
export const LAST_ACTIVITY_TICK_MS: number = 1000;
// NOTE: a scroll position at the end of the log can be a fraction off it.
export const LOG_END_SLACK_PX: number = 8;
// NOTE: a log and a raw result are on black, in the light theme too: `dark` gives what is in it the dark tokens.
export const TERMINAL: string = 'dark bg-(--tk-lane) text-ink';
