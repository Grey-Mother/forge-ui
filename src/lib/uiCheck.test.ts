import { hasNewShots, joinComments, lastAsked, splitComment, type ScreensDraft } from './uiCheck';
import type { ArtifactSummary, Gate, GateKind, OpenGate } from '../api/types';
import { beforeEach, describe, expect, it } from 'vitest';
import { screenshot } from '../test/helpers';

describe('the comments of Check the UI as one text', () => {
  const CAPTIONS: string[] = ['Board, desktop', 'Board, phone'];

  it.each<{ name: string; draft: ScreensDraft; text: string }>([
    {
      name: 'one box',
      draft: { pairs: { 'Board, phone': 'The title is cut off.' }, general: '' },
      text: '### Board, phone\nThe title is cut off.',
    },
    {
      name: 'all boxes, in the order of the screens',
      draft: {
        pairs: { 'Board, phone': 'Too wide.', 'Board, desktop': 'Two lines.\n\nAnd a third.' },
        general: 'Use the new icon.',
      },
      text: '### Board, desktop\nTwo lines.\n\nAnd a third.\n\n### Board, phone\nToo wide.\n\n### Anything else\nUse the new icon.',
    },
    {
      name: 'the general box only',
      draft: { pairs: {}, general: 'Use the new icon.' },
      text: '### Anything else\nUse the new icon.',
    },
    {
      name: 'a typed line that looks like a heading',
      draft: { pairs: { 'Board, desktop': 'Say:\n### Board, phone\nthere' }, general: '### Hi' },
      text: '### Board, desktop\nSay:\n\\### Board, phone\nthere\n\n### Anything else\n\\### Hi',
    },
    {
      name: 'a typed line that looks like a written one',
      draft: { pairs: {}, general: '\\### Hi' },
      text: '### Anything else\n\\\\### Hi',
    },
  ])('joins and splits $name', ({ draft, text }) => {
    const joined: string = joinComments(CAPTIONS, draft);
    expect(joined).toBe(text);
    expect(splitComment(joined)).toEqual(draft);
  });

  it('leaves out a box with only spaces', () => {
    const draft: ScreensDraft = { pairs: { 'Board, desktop': ' \n ' }, general: '  ' };
    expect(joinComments(CAPTIONS, draft)).toBe('');
  });

  it.each([
    { name: 'without headings', text: 'Fix the title.', general: 'Fix the title.', pairs: {} },
    {
      name: 'with text before the first heading',
      text: 'First.\n\n### Board, phone\nToo wide.\n\n### Anything else\nLast.',
      general: 'First.\n\nLast.',
      pairs: { 'Board, phone': 'Too wide.' },
    },
    {
      name: 'with a heading twice',
      text: '### Board, phone\nOne.\n### Board, phone\nTwo.',
      general: '',
      pairs: { 'Board, phone': 'One.\n\nTwo.' },
    },
    { name: 'that is empty', text: '', general: '', pairs: {} },
  ])('reads a comment $name', ({ text, general, pairs }) => {
    expect(splitComment(text)).toEqual({ pairs, general });
  });
});

describe('the round before', () => {
  let open: OpenGate & Gate;

  const gate = (kind: GateKind, status: Gate['status'], created: string): Gate => {
    const made: Gate = { id: crypto.randomUUID(), kind, status, created };

    return made;
  };

  beforeEach(() => {
    open = gate('ui_check', 'open', '2026-12-08T12:00:00.000Z') as OpenGate & Gate;
  });

  it('is the newest Check the UI before the open one', () => {
    const first: Gate = gate('ui_check', 'changes_requested', '2026-12-08T10:00:00.000Z');
    const second: Gate = gate('ui_check', 'changes_requested', '2026-12-08T11:00:00.000Z');
    const review: Gate = gate('code_review', 'changes_requested', '2026-12-08T11:30:00.000Z');
    expect(lastAsked([first, second, review, open], open)).toBe(second);
  });

  it('is none once it was approved', () => {
    const first: Gate = gate('ui_check', 'changes_requested', '2026-12-08T10:00:00.000Z');
    const second: Gate = gate('ui_check', 'approved', '2026-12-08T11:00:00.000Z');
    expect(lastAsked([first, second, open], open)).toBeUndefined();
  });

  it('is none in the first round', () => {
    expect(lastAsked([open], open)).toBeUndefined();
  });

  it.each([
    { name: 'a screenshot after the decision', created: '2026-12-08T11:31:00.000Z', isNew: true },
    { name: 'a screenshot before it', created: '2026-12-08T11:29:00.000Z', isNew: false },
  ])('knows $name', ({ created, isNew }) => {
    const asked: Gate = {
      ...gate('ui_check', 'changes_requested', '2026-12-08T11:00:00.000Z'),
      decided: '2026-12-08T11:30:00.000Z',
    };
    const shot: ArtifactSummary = screenshot('after', { created });
    expect(hasNewShots([shot], asked)).toBe(isNew);
  });

  it('takes no other artifact for a screenshot', () => {
    const asked: Gate = gate('ui_check', 'changes_requested', '2026-12-08T11:00:00.000Z');
    const plan: ArtifactSummary = screenshot('after', {
      type: 'plan',
      image: undefined,
      created: '2026-12-08T11:31:00.000Z',
    });
    expect(hasNewShots([plan], asked)).toBe(false);
  });
});
