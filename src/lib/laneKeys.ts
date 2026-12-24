import * as Dnd from '@dnd-kit/core';
import { hasSortableData } from '@dnd-kit/sortable';
import { isColumnId } from './board';

type Rects = Parameters<Dnd.CollisionDetection>[0]['droppableRects'];

/** A lane, or a card in one, and where it is. */
interface Spot {
  drop: Dnd.DroppableContainer;
  rect: Dnd.ClientRect;
}

const isLane = ({ id }: Dnd.DroppableContainer): boolean => isColumnId(String(id));

/** The drop targets that `keep` picks, sorted by one side of their boxes. */
function spotsIn(
  drops: Dnd.DroppableContainer[],
  rects: Rects,
  side: 'left' | 'top',
  keep: (drop: Dnd.DroppableContainer) => boolean,
): Spot[] {
  const spots: Spot[] = drops.filter(keep).flatMap((drop) => {
    const rect: Dnd.ClientRect | undefined = rects.get(drop.id);

    return rect ? [{ drop, rect }] : [];
  });

  return spots.sort((a, b) => a.rect[side] - b.rect[side]);
}

const lanesIn = (drops: Dnd.DroppableContainer[], rects: Rects): Spot[] =>
  spotsIn(drops, rects, 'left', isLane);

const cardsIn = (lane: Spot | undefined, drops: Dnd.DroppableContainer[], rects: Rects): Spot[] =>
  spotsIn(
    drops,
    rects,
    'top',
    (drop) => hasSortableData(drop) && drop.data.current.sortable.containerId === lane?.drop.id,
  );

const middleOf = ({ left, width }: Dnd.ClientRect): number => left + width / 2;

/** The lane the middle of the card in the hand is in. */
const laneUnder = (card: Dnd.ClientRect, lanes: Spot[]): Spot | undefined =>
  lanes.findLast(({ rect }) => rect.left <= middleOf(card));

/** For a drag by keyboard: the closest card in the lane the card is in, or that lane when empty. */
export const closestInLane: Dnd.CollisionDetection = (args) => {
  const { collisionRect, droppableContainers: drops, droppableRects: rects } = args;
  const lane: Spot | undefined = laneUnder(collisionRect, lanesIn(drops, rects));
  if (!lane) return [];
  const cards: Dnd.DroppableContainer[] = cardsIn(lane, drops, rects).map(({ drop }) => drop);
  // NOTE: never by distance to the lanes: a tall empty one is further than the cards of another.
  const droppableContainers: Dnd.DroppableContainer[] = cards.length ? cards : [lane.drop];

  return Dnd.closestCorners({ ...args, droppableContainers });
};

type Point = Exclude<ReturnType<Dnd.KeyboardCoordinateGetter>, void>;

/** One lane to the left or the right, at the same height. */
function besideLane(card: Dnd.ClientRect, lanes: Spot[], step: 1 | -1): Point | undefined {
  const from: number = lanes.findLastIndex(({ rect }) => rect.left <= middleOf(card));
  const to: Dnd.ClientRect | undefined = lanes[from + step]?.rect;

  return to && { x: middleOf(to) - card.width / 2, y: card.top };
}

/** Boxes this near each other are at the same height. */
const SAME_PX: number = 1;

/** Past the next card up or down in the same lane. */
function pastCard(card: Dnd.ClientRect, cards: Spot[], step: 1 | -1): Point | undefined {
  const isDown: boolean = step === 1;
  const next: Spot | undefined = isDown
    ? cards.find(({ rect }) => rect.top > card.top + SAME_PX)
    : cards.findLast(({ rect }) => rect.top < card.top - SAME_PX);

  if (!next) return undefined;
  const { left, top, bottom } = next.rect;

  return { x: left, y: isDown ? Math.max(top, bottom - card.height) : top };
}

/** Where an arrow key takes the card in the hand: along its lane, or to the lane beside it. */
export const laneCoordinates: Dnd.KeyboardCoordinateGetter = (event, { context }) => {
  const { collisionRect: card, droppableContainers, droppableRects: rects } = context;
  if (!card) return undefined;
  const drops: Dnd.DroppableContainer[] = droppableContainers.getEnabled();
  const lanes: Spot[] = lanesIn(drops, rects);
  const cards = (): Spot[] => cardsIn(laneUnder(card, lanes), drops, rects);
  switch (event.code) {
    case 'ArrowLeft':
      return besideLane(card, lanes, -1);
    case 'ArrowRight':
      return besideLane(card, lanes, 1);
    case 'ArrowUp':
      return pastCard(card, cards(), -1);
    case 'ArrowDown':
      return pastCard(card, cards(), 1);
    default:
      return undefined;
  }
};
