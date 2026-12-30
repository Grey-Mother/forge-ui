import type { ArtifactSummary, Gate, OpenGate } from '../api/types';
import { isScreenshot, timeOf } from './screenshots';

// NOTE: `pairs` by the caption of the pair, as in "Board, desktop".
export interface ScreensDraft {
  pairs: Record<string, string>;
  general: string;
}

export const NO_SCREENS_DRAFT: ScreensDraft = { pairs: {}, general: '' };

const GENERAL: string = 'Anything else';
// NOTE: also a line typed with backslashes before the marks, so that it reads back as it was typed.
const TYPED_HEADING: RegExp = /^(\\*### )/gm;
const WRITTEN_HEADING: RegExp = /^\\(\\*### )/gm;
const HEADING: RegExp = /^### (.*)$/m;

const isGeneral = (heading: string): boolean => heading === GENERAL;
const isUiCheck = ({ kind }: OpenGate): boolean => kind === 'ui_check';
const asksChanges = ({ status }: Gate): boolean => status === 'changes_requested';
const joinTexts = (...texts: string[]): string => texts.filter(Boolean).join('\n\n');

function blockOf(heading: string, typed: string = ''): string {
  const text: string = typed.trim().replace(TYPED_HEADING, '\\$1');
  const block: string = text && `### ${heading}\n${text}`;

  return block;
}

export function joinComments(captions: string[], { pairs, general }: ScreensDraft): string {
  const blocks: string[] = captions.map((caption) => blockOf(caption, pairs[caption]));
  const comment: string = joinTexts(...blocks, blockOf(GENERAL, general));

  return comment;
}

const textOf = (written: string): string => written.trim().replace(WRITTEN_HEADING, '$1');

// NOTE: a split on a pattern with a group gives what is before the first heading, then heading and text in turn.
export function splitComment(comment: string): ScreensDraft {
  const [before = '', ...parts]: string[] = comment.split(HEADING);
  const pairs: Map<string, string> = new Map();
  let general: string = textOf(before);
  for (let i: number = 0; i < parts.length; i += 2) {
    const heading: string = (parts[i] ?? '').trim();
    const text: string = textOf(parts[i + 1] ?? '');
    if (isGeneral(heading)) general = joinTexts(general, text);
    else pairs.set(heading, joinTexts(pairs.get(heading) ?? '', text));
  }

  return { pairs: Object.fromEntries(pairs), general };
}

export function lastAsked(gates: Gate[], open: OpenGate): Gate | undefined {
  const isEarlier = (gate: Gate): boolean => gate.id !== open.id && timeOf(gate) <= timeOf(open);
  const before: Gate | undefined = gates.findLast((gate) => isUiCheck(gate) && isEarlier(gate));
  const asked: Gate | undefined = before && asksChanges(before) ? before : undefined;

  return asked;
}

export function hasNewShots(artifacts: ArtifactSummary[], { decided, created }: Gate): boolean {
  const since: number = Date.parse(decided ?? created);
  const hasNew: boolean = artifacts.some((shot) => isScreenshot(shot) && timeOf(shot) > since);

  return hasNew;
}
