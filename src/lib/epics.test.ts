import { describe, expect, it } from 'vitest';
import type { TicketSummary } from '../api/types';
import { epicTicket, listedTicket, taskOf } from '../test/helpers';
import * as Epics from './epics';

describe('what an epic and its tasks are called', () => {
  const task: TicketSummary = taskOf(epicTicket(), 3);

  it('names a task by its epic and its number', () => {
    expect(Epics.taskText(task)).toBe('task 3 of 4 of epic GM-6');
    expect(Epics.taskLabel(task)).toBe('GM-6 · 3/4');
    expect(Epics.epicSaid(task)).toBe('task 3 of 4 of epic GM-6');
  });

  it.each<{ what: string; ticket: TicketSummary }>([
    { what: 'an ordinary ticket', ticket: listedTicket() },
    { what: 'a task whose epic was deleted', ticket: { ...task, parent: undefined } },
    { what: 'a task of an older forge', ticket: { ...task, part_number: undefined } },
  ])('has no task to name for $what', ({ ticket }) => {
    expect(Epics.taskText(ticket)).toBeUndefined();
    expect(Epics.taskLabel(ticket)).toBeUndefined();
    expect(Epics.epicSaid(ticket)).toBeUndefined();
  });

  it('says of an epic how far it is', () => {
    expect(Epics.shareText(epicTicket())).toBe('1/4');
    expect(Epics.epicSaid(epicTicket({ parts_paused: true }))).toBe(
      'epic, Paused, 1 of 4 tasks done',
    );
  });
});

it.each<{ key: string; color: string }>([
  { key: 'GM-300', color: 'var(--epic-1)' },
  { key: 'GM-201', color: 'var(--epic-2)' },
  { key: 'GM-6', color: 'var(--epic-3)' },
  { key: 'GM-7', color: 'var(--epic-4)' },
  { key: 'imported', color: 'var(--epic-1)' },
])('gives $key always the same colour', ({ key, color }) => {
  expect(Epics.epicColor(key)).toBe(color);
});
