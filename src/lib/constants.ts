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
