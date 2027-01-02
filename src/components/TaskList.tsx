import type { ProposedPart, TicketPart } from '../api/types';
import { Link } from 'react-router';
import { isBacklog, isDone } from '../lib/board';
import { LIST_AND } from '../lib/constants';
import { cx, plural } from '../lib/format';
import { doingOf } from '../lib/pipeline';
import type { ReactNode } from 'react';

export function startOf({
  waits_for,
  start_by_hand,
}: Pick<ProposedPart, 'waits_for' | 'start_by_hand'>): string {
  const others: string[] = waits_for.map(String);
  const waits: string = `waits for ${LIST_AND.format(others)}`;
  const after: string = start_by_hand ? `${waits}, then start by hand` : waits;
  const alone: string = start_by_hand ? 'start by hand' : 'starts now';
  const start: string = others.length ? after : alone;

  return start;
}

type Task = ProposedPart | TicketPart;

/** Whether a task is a ticket already, and not only proposed by a plan. */
const isTicket = (task: Task): task is TicketPart => 'id' in task;

/** What a task in the backlog still waits for, or nothing when forge starts it by itself. */
function leftOf({ waits_for, start_by_hand }: TicketPart, tasks: Task[]): string {
  const isLeft = (number: number): boolean =>
    tasks.some((task) => task.number === number && isTicket(task) && !isDone(task));

  const left: number[] = waits_for.filter(isLeft);
  const start: string =
    left.length || start_by_hand ? `, ${startOf({ waits_for: left, start_by_hand })}` : '';

  return start;
}

function stateOf(task: TicketPart, tasks: Task[]): string {
  if (task.needs_person) return 'Needs a person';
  const state: string = isBacklog(task) ? `Not started${leftOf(task, tasks)}` : doingOf(task);

  return state;
}

const withoutOwner = (repository: string): string => repository.split('/').pop() ?? repository;

function TaskTitle({ task }: { task: Task }): ReactNode {
  if (!isTicket(task)) return task.title;

  return (
    <Link to={`/tickets/${task.id}`} className="underline-offset-2 hover:underline">
      <span className="text-muted font-mono text-caption">{task.key}</span> {task.title}
    </Link>
  );
}

function TaskRow({ task, tasks }: { task: Task; tasks: Task[] }): ReactNode {
  const { number, repositories }: Task = task;

  return (
    <li className="border-line col-span-full grid grid-cols-subgrid items-baseline border-b py-2 [overflow-wrap:anywhere] first:pt-0 last:border-b-0 last:pb-0">
      <span className="font-mono text-caption">{number}</span>
      <span title={repositories.join(', ')} className="text-muted text-caption">
        {repositories.map(withoutOwner).join(', ')}
      </span>
      <span className="text-body font-medium">
        <TaskTitle task={task} />
      </span>
      <span
        className={cx(
          'text-caption col-start-3 @md:col-start-4',
          isTicket(task) && task.needs_person ? 'text-(--tk-ask)' : 'text-muted',
        )}
      >
        {isTicket(task) ? stateOf(task, tasks) : startOf(task)}
      </span>
    </li>
  );
}

const byNumber = (a: Task, b: Task): number => a.number - b.number;

export function TaskList({ tasks }: { tasks: Task[] }): ReactNode {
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
          <TaskRow key={task.number} task={task} tasks={tasks} />
        ))}
      </ol>
    </div>
  );
}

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
