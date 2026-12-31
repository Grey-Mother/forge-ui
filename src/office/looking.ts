/** Where a tour or the TV looks: the whole floor, a room of `VIEWS` in world.ts, a ticket or a person. */
export type Look = Shot | { ticket: string } | { member: string };
export type Shot =
  | 'all'
  | 'wall'
  | 'intake'
  | 'plan'
  | 'build'
  | 'review'
  | 'checks'
  | 'done'
  | 'library'
  | 'trophies'
  | 'you';

export type Corner = Exclude<Shot, 'all'>;

export const ROOM_TITLE: Record<Corner, string> = {
  wall: 'The numbers',
  intake: 'Backlog',
  plan: 'Plan',
  build: 'Build',
  review: 'Review',
  checks: 'Checks',
  done: 'Shipped',
  library: 'Plans and designs',
  trophies: 'Trophies',
  you: 'Waiting for a person',
};
