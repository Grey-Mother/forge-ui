import type { ProposedPart } from '../api/types';
import { plural } from '../lib/format';
import type { ReactNode } from 'react';

const AND: Intl.ListFormat = new Intl.ListFormat('en', { type: 'conjunction' });

/** When a task starts, in words. */
export function startOf({
  waits_for,
  start_by_hand,
}: Pick<ProposedPart, 'waits_for' | 'start_by_hand'>): string {
  const others: string[] = waits_for.map(String);
  const waits: string = `waits for ${AND.format(others)}`;
  const after: string = start_by_hand ? `${waits}, then start by hand` : waits;
  const alone: string = start_by_hand ? 'start by hand' : 'starts now';
  const start: string = others.length ? after : alone;

  return start;
}

const withoutOwner = (repository: string): string => repository.split('/').pop() ?? repository;

function TaskRow({ task }: { task: ProposedPart }): ReactNode {
  const { number, repositories, title }: ProposedPart = task;

  return (
    <li className="border-line col-span-full grid grid-cols-subgrid items-baseline border-b py-2 [overflow-wrap:anywhere] first:pt-0 last:border-b-0 last:pb-0">
      <span className="font-mono text-caption">{number}</span>
      <span title={repositories.join(', ')} className="text-muted text-caption">
        {repositories.map(withoutOwner).join(', ')}
      </span>
      <span className="text-body font-medium">{title}</span>
      <span className="text-muted text-caption col-start-3 @md:col-start-4">{startOf(task)}</span>
    </li>
  );
}

const byNumber = (a: ProposedPart, b: ProposedPart): number => a.number - b.number;

/** The tasks of a plan or of an epic, in their order. */
export function TaskList({ tasks }: { tasks: ProposedPart[] }): ReactNode {
  return (
    <div className="@container">
      {/* NOTE: Safari takes a list without markers for no list, unless its role says so. */}
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ol
        role="list"
        aria-label="Tasks"
        className="grid grid-cols-[auto_fit-content(35%)_minmax(0,1fr)] gap-x-2.5 @md:grid-cols-[auto_fit-content(35%)_minmax(0,1fr)_auto]"
      >
        {tasks.toSorted(byNumber).map((task) => (
          <TaskRow key={task.number} task={task} />
        ))}
      </ol>
    </div>
  );
}

/** The tasks a plan proposes, to read before choosing between them and one build. */
export function ProposedTasks({ tasks }: { tasks: ProposedPart[] }): ReactNode {
  return (
    <div className="grid grid-cols-1 gap-2">
      <p className="text-body">
        This plan is too big for one build. {plural(tasks.length, 'task')}:
      </p>
      <TaskList tasks={tasks} />
    </div>
  );
}
