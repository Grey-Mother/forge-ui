import { render } from '@testing-library/react';
import { createElement } from 'react';
import { expect, it } from 'vitest';
import { Markdown } from '../components/Markdown';
import * as Plan from './planComments';

const MARKDOWN =
  '# Plan\n\nOne line\ntwo lines\n\n```sh\n# not a heading\nrun\n```\n\n## Tests\n\n- a';

function rendered(): HTMLElement {
  const plan = document.createElement('div');
  plan.innerHTML =
    '<h1 data-line="1">Plan</h1><p data-line="3">One <b>line</b>\ntwo lines</p>' +
    '<pre data-line="7"><code># not a heading\nrun\n</code></pre>' +
    '<h2 data-line="11">Tests</h2><ul><li data-line="13">a</li></ul>';

  return plan;
}

it('finds the headings, and none inside code', () => {
  expect(Plan.headingsOf(MARKDOWN)).toEqual([
    { line: 1, text: 'Plan' },
    { line: 11, text: 'Tests' },
  ]);
});

it('reads a heading without the marks that close it, however long the line is', () => {
  const spaces = ' '.repeat(200_000);
  const started = performance.now();
  expect(Plan.headingsOf(`# Goal ##  \r\n##${spaces}C#${spaces}x`)).toEqual([
    { line: 1, text: 'Goal' },
    { line: 2, text: `C#${spaces}x` },
  ]);

  // NOTE: a regex that goes back over the spaces takes a minute here, and this a few ms.
  expect(performance.now() - started).toBeLessThan(1_000);
});

it('knows the lines of picked words, and finds the words again', () => {
  const plan = rendered();
  const range = document.createRange();
  range.setStart(plan.querySelector('b')!.firstChild!, 0);
  range.setEnd(plan.querySelector('p')!.lastChild!, 4);
  const words = Plan.wordsIn(plan, range)!;
  expect(words).toMatchObject({ line: 3, to: 4, quote: 'line\ntwo' });
  expect(Plan.rangeOf(plan, words)?.toString()).toBe('line\ntwo');
  expect(Plan.wholePart(plan, plan.querySelector('pre')!)).toMatchObject({ line: 7, to: 8 });
});

it('counts the lines of code by its text, with a fence or indented by spaces', () => {
  const children = 'Run\n\n    one\n    two\n\nor\n\n```sh\nthree\n```';
  const { container } = render(createElement(Markdown, { numbered: true, children }));
  const [indented, fenced] = container.querySelectorAll('pre');
  expect(Plan.wholePart(container, indented!)).toMatchObject({ line: 3, to: 4 });
  expect(Plan.wholePart(container, fenced!)).toMatchObject({ line: 9, to: 9 });
});

it('writes the comments as one, in plan order, without the empty ones', () => {
  const plan = rendered();
  const on = (tag: string, id: number, text: string): Plan.PlanComment => ({
    ...Plan.wholePart(plan, plan.querySelector<HTMLElement>(tag)!),
    id,
    text,
  });
  const draft = {
    comments: [on('li', 1, ' Test b too '), on('h1', 2, ' '), on('p', 3, 'Why two?')],
    note: 'Shorter, please.',
  };
  expect(Plan.countOf(draft)).toBe(3);
  expect(Plan.toGateComment(draft, MARKDOWN, '')).toBe(
    '**Lines 3–4 · Plan**\n> One line\n> two lines\n\nWhy two?\n\n' +
      '**Line 13 · Tests**\n> a\n\nTest b too\n\nShorter, please.',
  );
});
