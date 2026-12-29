import type { RunEvent, RunEventType } from '../api/types';
import { describe, expect, it } from 'vitest';
import { shortLines } from './runLog';

describe('shortLines', () => {
  const events = (...all: [RunEventType, string][]): RunEvent[] =>
    all.map(([type, text], i) => ({ seq: i + 1, time: '2026-12-28T14:02:00.000Z', type, text }));

  const tools = (...texts: string[]): RunEvent[] =>
    events(...texts.map((text): [RunEventType, string] => ['tool', text]));

  it.each([
    { texts: ['read a'], line: '1 file read' },
    { texts: ['read a', 'read b'], line: '2 files read' },
    { texts: ['patch a', 'write b', 'edit c'], line: '3 edited' },
    { texts: ['shell ls'], line: '1 command' },
    { texts: ['grep x'], line: '1 search' },
    { texts: ['glob *', 'grep x'], line: '2 searches' },
    { texts: ['webfetch u', 'constructor x', 'reader y'], line: '3 other' },
    {
      texts: ['task t', 'shell ls', 'edit a', 'read a'],
      line: '1 file read, 1 edited, 1 command, 1 other',
    },
  ])('counts $texts as "$line"', ({ texts, line }) => {
    expect(shortLines(tools(...texts))).toEqual([{ type: 'tools', seq: 1, text: line }]);
  });

  it('counts the tool calls between steps and errors apart', () => {
    const all: RunEvent[] = events(
      ['step', 'Reading'],
      ['tool', 'read a'],
      ['error', 'shell pnpm test (exit code 1)'],
      ['tool', 'edit a'],
      ['tool', 'edit b'],
    );

    expect(shortLines(all)).toEqual([
      all[0],
      { type: 'tools', seq: 2, text: '1 file read' },
      all[2],
      { type: 'tools', seq: 4, text: '2 edited' },
    ]);
  });
});
