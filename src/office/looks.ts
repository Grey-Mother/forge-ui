// What each agent looks like. The uniform says which department it works in; face, hair and glasses
// say which person, so that two builders at work are two people in the same helmet.
import type { Room } from './cast';

export interface Look {
  skin: string;
  hair: string;
  hairStyle: string;
  isHatted: boolean;
  shirt: string;
  /** Under a rolled-up sleeve the arm is skin. */
  isRolled: boolean;
  trousers: string;
  shoes: string;
  /** The parts worn on top, each with its colour. */
  wears: [part: string, color: string][];
}

type Uniform = Pick<Look, 'shirt' | 'trousers' | 'shoes' | 'wears'> & Partial<Look>;

const SKIN = ['#f6d3b8', '#eebf9b', '#d9a07a', '#b97a53', '#8d5a3c', '#6b4330'];
const HAIR = ['#2b2320', '#4a3226', '#7a4c2b', '#b5793f', '#d9b36c', '#8f3f22', '#8d8a88'];
const STYLES = ['hairShort', 'hairSide', 'hairBob', 'hairLong', 'hairBun', 'hairCurly', 'hairPony'];

/** One for each department: whoever works there wears it, the ones at the counter too. */
const UNIFORMS: Record<Room, Uniform> = {
  plan: {
    shirt: '#2f8599',
    trousers: '#3b4256',
    shoes: '#f4f1ea',
    wears: [
      ['collar', '#2f8599'],
      ['badge', '#ffffff'],
    ],
  },
  build: {
    shirt: '#5b6b8c',
    trousers: '#3d4a68',
    shoes: '#b4532f',
    isRolled: true,
    wears: [
      ['vest', '#f2a33a'],
      ['stripes', '#fff6d8'],
      ['helmet', '#f7c948'],
    ],
  },
  review: {
    shirt: '#fbf7ee',
    trousers: '#5a4a3c',
    shoes: '#3a3d46',
    wears: [
      ['vest', '#d49a3a'],
      ['tie', '#6b4a2f'],
    ],
  },
  deploy: {
    shirt: '#4f9a5b',
    trousers: '#4a5a48',
    shoes: '#f4f1ea',
    isRolled: true,
    wears: [
      ['cap', '#3c7d48'],
      ['apron', '#e8dcc4'],
    ],
  },
};

/** A number that is always the same for the same text (FNV-1a). */
export function hashOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1)
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;

  return hash;
}

export function lookOf(room: Room, person: string): Look {
  const seed: number = hashOf(person);
  const pick = <T>(list: T[], by: number): T => list[Math.floor(seed / by) % list.length]!;
  const uniform: Uniform = UNIFORMS[room];
  const hair: string = pick(HAIR, 7);
  const hairStyle: string = pick(STYLES, 53);
  const isBearded: boolean = /Short|Side|Curly/.test(hairStyle) && Math.floor(seed / 389) % 5 < 2;
  const hasGlasses: boolean = Math.floor(seed / 17) % 5 < 2;
  // NOTE: thick hair would come through a hat.
  const hasHat: boolean = uniform.wears.some(([part]) => part === 'cap' || part === 'helmet');
  const underHat: string = /Long|Bob|Pony/.test(hairStyle) ? hairStyle : 'hairShort';

  return {
    skin: pick(SKIN, 3),
    hair,
    hairStyle: hasHat ? underHat : hairStyle,
    isHatted: hasHat,
    isRolled: false,
    ...uniform,
    wears: [
      ...uniform.wears,
      ...(isBearded ? [['beard', hair] as [string, string]] : []),
      ...(hasGlasses ? [['glasses', '#26272c'] as [string, string]] : []),
    ],
  };
}
