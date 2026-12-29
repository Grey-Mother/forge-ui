import { render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../components/Markdown';
import { planComment } from '../test/helpers';
import * as Plan from './planComments';

function rendered(): HTMLElement {
  const plan = document.createElement('div');
  plan.dataset.plan = 'plan-1';
  plan.dataset.version = 'v2';
  plan.innerHTML =
    '<h1 data-line="1">Plan</h1><p data-line="3">One <b>line</b>\ntwo lines</p>' +
    '<pre data-line="7"><code># not a heading\nrun\n</code></pre>' +
    '<h2 data-line="11">Tests</h2><ul><li data-line="13">a</li></ul>';

  return plan;
}

it('knows the lines of picked words, and finds the words again', () => {
  const plan = rendered();
  const range = document.createRange();
  range.setStart(plan.querySelector('b')!.firstChild!, 0);
  range.setEnd(plan.querySelector('p')!.lastChild!, 4);
  const words = Plan.wordsIn(plan, range)!;
  expect(words).toEqual({
    artifact_id: 'plan-1',
    version: 'v2',
    start_line: 3,
    end_line: 4,
    quote: 'line\ntwo',
    anchor: { from: 1, start: 4, until: 1, end: 12 },
  });
  expect(Plan.rangeOf(plan, words)?.toString()).toBe('line\ntwo');
  expect(Plan.wholePart(plan, plan.querySelector('pre')!)).toMatchObject({
    start_line: 7,
    end_line: 8,
  });
});

it('counts the lines of code by its text, with a fence or indented by spaces', () => {
  const children = 'Run\n\n    one\n    two\n\nor\n\n```sh\nthree\n```';
  const { container } = render(createElement(Markdown, { numbered: true, children }));
  const [indented, fenced] = container.querySelectorAll('pre');
  expect(Plan.wholePart(container, indented!)).toMatchObject({ start_line: 3, end_line: 4 });
  expect(Plan.wholePart(container, fenced!)).toMatchObject({ start_line: 9, end_line: 9 });
});

const HERE = { artifact_id: 'plan-1', version: 'v2' };

describe('a comment without an anchor', () => {
  const LISTS =
    '<p data-line="10">Ten\nEleven\nTwelve</p><pre data-line="20"><code>a\nb\nc</code></pre>' +
    '<ul><li data-line="30">Outer<ul><li data-line="31">Inner</li></ul></li></ul>';

  const plan = (): HTMLElement => {
    const box = rendered();
    box.innerHTML = LISTS;

    return box;
  };

  it.each([
    { says: 'a line inside a paragraph', lines: [12, 12], marks: 'Ten\nEleven\nTwelve' },
    { says: 'a line inside a block of code', lines: [22, 22], marks: 'a\nb\nc' },
    { says: 'a part that starts in it, over the one before', lines: [12, 20], marks: 'a\nb\nc' },
    { says: 'the innermost item of a list', lines: [31, 31], marks: 'Inner' },
    { says: 'every part of a range', lines: [10, 20], marks: 'Ten\nEleven\nTwelvea\nb\nc' },
    { says: 'nothing above every part', lines: [2, 3], marks: undefined },
  ])('marks $says', ({ lines: [start_line, end_line], marks }) => {
    const comment = planComment({ ...HERE, start_line, end_line, anchor: undefined });
    expect(Plan.rangeOf(plan(), comment)?.toString()).toBe(marks);
  });

  it('marks whole parts when its anchor is not in this plan', () => {
    const anchor = { from: 40, start: 0, until: 40, end: 2 };
    const comment = planComment({ ...HERE, start_line: 31, end_line: 31, anchor });
    expect(Plan.rangeOf(plan(), comment)?.toString()).toBe('Inner');
  });
});

it.each([
  { says: 'this version', over: HERE, place: 'Lines 3–4', marks: true },
  {
    says: 'an edit before it',
    over: { ...HERE, version: 'v1' },
    place: 'Earlier version, lines 3–4',
    marks: false,
  },
  {
    says: 'another plan',
    over: { ...HERE, artifact_id: 'plan-0' },
    place: 'Earlier version, lines 3–4',
    marks: false,
  },
])('places a comment on $says', ({ over, place, marks }) => {
  const comment = planComment({ ...over, start_line: 3, end_line: 4 });
  expect(Plan.placeLabel(comment, { id: 'plan-1', modified: 'v2' })).toBe(place);
  expect(!!Plan.rangeOf(rendered(), comment)).toBe(marks);
});

it('orders comments by their line, then their place in it, then their age', () => {
  const anchor = { from: 1, start: 9, until: 1, end: 12 };
  const comments = [
    planComment({ id: 'late', start_line: 9, anchor: undefined }),
    planComment({ id: 'far', start_line: 3, anchor }),
    planComment({ id: 'old', start_line: 3, anchor: undefined }),
    planComment({ id: 'new', start_line: 3, anchor: undefined }),
  ];

  expect(Plan.inPlanOrder(comments).map(({ id }) => id)).toEqual(['old', 'new', 'far', 'late']);
});

it.each([
  { says: 'my own', over: {}, editable: true },
  { says: 'my sent', over: { sent: '2026-12-08T11:00:00.000Z' }, editable: false },
  { says: "someone else's", over: { user_id: 'jonas@example.com' }, editable: false },
])('lets me change $says comment: $editable', ({ over, editable }) => {
  expect(Plan.isEditable(planComment(over), 'maya@example.com')).toBe(editable);
});

describe('what an approval leaves unsent', () => {
  const [mine, sent] = [planComment(), planComment({ sent: '2026-12-08T11:00:00.000Z' })];
  const words = { ...HERE, start_line: 3, end_line: 4, quote: 'two', anchor: mine.anchor! };
  const writing = { words, text: 'Why?' };

  it.each([
    { says: 'nothing', comments: [sent], draft: Plan.NO_DRAFT, count: 0 },
    { says: 'a comment', comments: [mine, sent], draft: Plan.NO_DRAFT, count: 1 },
    { says: 'one being typed', comments: [], draft: { note: '', writing }, count: 1 },
    {
      says: 'one with no word yet',
      comments: [],
      draft: { note: ' ', writing: { words, text: ' ' } },
      count: 0,
    },
    {
      says: 'an edit once',
      comments: [mine],
      draft: { note: '', writing: { edited: mine, text: 'Else' } },
      count: 1,
    },
    { says: 'all of them', comments: [mine], draft: { note: 'Shorter', writing }, count: 3 },
  ])('counts $says', ({ comments, draft, count }) => {
    expect(Plan.toUnsent({ comments }, draft).count).toBe(count);
  });

  it.each([
    { says: 'nothing to warn about', count: 0, hasFailed: false, warning: undefined },
    { says: 'unread comments', count: 0, hasFailed: true, warning: Plan.UNSENT_UNREAD },
    {
      says: 'one',
      count: 1,
      hasFailed: false,
      warning: '1 comment on this plan isn’t sent. Approving starts the build without it.',
    },
    {
      says: 'more',
      count: 2,
      hasFailed: false,
      warning: '2 comments on this plan aren’t sent. Approving starts the build without them.',
    },
  ])('warns of $says', ({ count, hasFailed, warning }) => {
    const unsent = { saved: 0, count, hasFailed, isPending: false };
    expect(Plan.approveWarning(unsent)).toBe(warning);
  });
});

it('cuts a quote at what forge takes, and leaves out one without a word', () => {
  const words = Plan.wholePart(rendered(), rendered().querySelector('p')!);
  const long = 'x'.repeat(Plan.MAX_COMMENT + 1);
  expect(Plan.toCreateComment({ ...words, quote: long }, 'Why?')).toEqual({
    ...words,
    body: 'Why?',
    quote: 'x'.repeat(Plan.MAX_COMMENT),
  });

  expect(Plan.toCreateComment({ ...words, quote: '' }, 'Why?')).not.toHaveProperty('quote');
});
