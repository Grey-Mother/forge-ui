import { GENERAL, HEADING, TYPED_HEADING, WRITTEN_HEADING } from './constants';
import type { ArtifactSummary, Gate, OpenGate } from '../api/types';
import { isScreenshot, timeOf } from './screenshots';
import { isUiCheck } from './pipeline';

// NOTE: `pairs` by the caption of the pair, as in "Board, desktop".
export interface ScreensDraft {
  pairs: Record<string, string>;
  general: string;
}

export const NO_SCREENS_DRAFT: ScreensDraft = { pairs: {}, general: '' };

const isGeneral = (heading: string): boolean => heading === GENERAL;
const asksChanges = ({ status }: Gate): boolean => status === 'changes_requested';
const joinTexts = (...texts: string[]): string => texts.filter(Boolean).join('\n\n');

function blockOf(heading: string, typed: string = ''): string {
  const text: string = typed.trim().replace(TYPED_HEADING, '\\$1');
  const block: string = text && `### ${heading}\n${text}`;

  return block;
}

export function joinComments(captions: string[], { pairs, general }: ScreensDraft): string {
  const blocks: string[] = captions.map((caption) => blockOf(caption, pairs[caption]));
  const rest: string = blockOf(GENERAL, general);
  const comment: string = joinTexts(...blocks, rest);

  return comment;
}

const textOf = (written: string): string => written.trim().replace(WRITTEN_HEADING, '$1');

// NOTE: a split on a pattern with a group gives what is before the first heading, then heading and text in turn.
export function splitComment(comment: string): ScreensDraft {
  const [before = '', ...parts]: string[] = comment.split(HEADING);
  const pairs: Map<string, string> = new Map();
  let general: string = textOf(before);
  for (let i: number = 0; i < parts.length; i += 2) {
    const [heading = '', written = '']: string[] = parts.slice(i, i + 2);
    const caption: string = heading.trim();
    const text: string = textOf(written);
    const earlier: string = pairs.get(caption) ?? '';
    const joined: string = joinTexts(earlier, text);
    if (isGeneral(caption)) general = joinTexts(general, text);
    else pairs.set(caption, joined);
  }

  return { pairs: Object.fromEntries(pairs), general };
}

export function lastAsked(gates: Gate[], open: OpenGate): Gate | undefined {
  const isEarlier = (gate: Gate): boolean => gate.id !== open.id && timeOf(gate) <= timeOf(open);
  const before: Gate | undefined = gates.findLast(
    (gate) => isUiCheck(gate.kind) && isEarlier(gate),
  );
  const asked: Gate | undefined = before && asksChanges(before) ? before : undefined;

  return asked;
}

export function hasNewShots(artifacts: ArtifactSummary[], { decided, created }: Gate): boolean {
  const last: string = decided ?? created;
  const since: number = Date.parse(last);
  const hasNew: boolean = artifacts.some((shot) => isScreenshot(shot) && timeOf(shot) > since);

  return hasNew;
}
