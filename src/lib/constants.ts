// NOTE: forge refuses a longer list.
export const WAITS_FOR_MAX: number = 20;
export const FOUND_MAX: number = 8;
// NOTE: lower is higher in the list of tickets found.
export const FOUND_PLACE: Record<'named' | 'open' | 'over', number> = {
  named: 0,
  open: 1,
  over: 2,
};
