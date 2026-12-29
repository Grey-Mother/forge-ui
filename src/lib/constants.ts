// NOTE: forge refuses a longer list.
export const WAITS_FOR_MAX: number = 20;
export const FOUND_MAX: number = 8;
// NOTE: lower is higher in the list of tickets found.
export const FOUND_PLACE: Record<'named' | 'open' | 'over', number> = {
  named: 0,
  open: 1,
  over: 2,
};
// NOTE: a run's last batch of events can arrive just after its end.
export const RUN_LOG_SETTLE_MS: number = 30_000;
export const LAST_ACTIVITY_TICK_MS: number = 1000;
// NOTE: a scroll position at the end of the log can be a fraction off it.
export const LOG_END_SLACK_PX: number = 8;
