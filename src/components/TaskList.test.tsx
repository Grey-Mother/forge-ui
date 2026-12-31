import { render, screen, within } from '@testing-library/react';
import { ProposedTasks, TaskList, startOf } from './TaskList';
import { proposedTask, proposedTasks } from '../test/helpers';
import type { ProposedPart } from '../api/types';
import { describe, expect, it } from 'vitest';

describe('the list of tasks', () => {
  const rows = (): (string | null)[][] =>
    within(screen.getByRole('list', { name: 'Tasks' }))
      .getAllByRole('listitem')
      .map((row) => [...row.children].map(({ textContent }) => textContent));

  it.each([
    { waits_for: [], start_by_hand: false, says: 'starts now' },
    { waits_for: [1], start_by_hand: false, says: 'waits for 1' },
    { waits_for: [1, 2], start_by_hand: false, says: 'waits for 1 and 2' },
    { waits_for: [], start_by_hand: true, says: 'start by hand' },
    { waits_for: [1], start_by_hand: true, says: 'waits for 1, then start by hand' },
  ])('says "$says"', ({ says, ...task }) => {
    expect(startOf(task)).toBe(says);
  });

  it('is in the order of the numbers, whatever order forge sends', () => {
    render(<TaskList tasks={proposedTasks()} />);
    expect(rows()).toEqual([
      ['1', 'api', 'Store the retries', 'starts now'],
      ['2', 'web', 'Show the retries', 'waits for 1'],
      ['3', 'api, web', 'Turn it on for everyone', 'start by hand'],
    ]);

    expect(screen.getByText('api, web')).toHaveAttribute('title', 'example/api, example/web');
  });

  it('shows six tasks and a long title in full', () => {
    const title: string = 'Long'.repeat(75);
    const tasks: ProposedPart[] = [1, 2, 3, 4, 5, 6].map((number) =>
      proposedTask({ number, title }),
    );

    render(<ProposedTasks tasks={tasks} />);
    expect(rows().map(([, , shown]) => shown)).toEqual(tasks.map((task) => task.title));
    expect(screen.getByText(/^This plan is too big/)).toHaveTextContent(
      'This plan is too big for one build. 6 tasks:',
    );
  });
});
