import { expect, it } from 'vitest';
import type { TicketSummary } from '../api/types';
import { epicTicket, taskOf } from '../test/helpers';
import { partsOf, searchTickets } from './search';

const ticket = (key: string, over: Partial<TicketSummary> = {}): TicketSummary =>
  ({
    id: key,
    key,
    title: 'Limit the rate',
    description: '',
    tags: [],
    status: 'in_progress',
    station: 'build',
    user_id: 'maya@example.com',
    ...over,
  }) as TicketSummary;

const gate = { id: 'g', kind: 'plan_approval' } as TicketSummary['gate'];
const keys = (tickets: TicketSummary[], q: string) =>
  searchTickets(tickets, q, () => 'Maya Cohen').map(({ ticket: t }) => t.key);

it('puts the exact key first, then who needs a person, and what is finished last', () => {
  const list = [
    ticket('GM-1', { status: 'done' }),
    ticket('GM-2', { title: 'Other', description: 'limit' }),
    ticket('GM-3'),
    ticket('GM-4', { status: 'failed' }),
    ticket('GM-5', { status: 'waiting', gate }),
  ];
  expect(keys(list, 'limit')).toEqual(['GM-5', 'GM-4', 'GM-3', 'GM-2', 'GM-1']);
  expect(keys(list, 'gm-1')).toEqual(['GM-1']);
  expect(keys([ticket('GM-12', { status: 'waiting', gate }), ...list], 'gm-1')[0]).toBe('GM-1');
});

it('needs every word, and finds a creator by the start of a name only', () => {
  const list = [ticket('GM-1', { tags: ['api'] })];
  expect(keys(list, 'rate API')).toEqual(['GM-1']);
  expect(keys(list, 'rate web')).toEqual([]);
  expect(keys(list, 'ohen')).toEqual([]);
  expect(searchTickets(list, 'rate co', () => 'Maya Cohen')).toMatchObject([{ byCreator: true }]);
  expect(keys(list, '  ')).toEqual([]);
});

it('finds an epic and its tasks by the key of the epic, the epic first', () => {
  const epic: TicketSummary = epicTicket();
  const tasks: TicketSummary[] = [1, 2].map((n) => taskOf(epic, n, { key: `GM-9${n}` }));
  expect(keys([...tasks, epic, ticket('GM-1')], 'gm-6')).toEqual(['GM-6', 'GM-91', 'GM-92']);
});

it('cuts a text at its matches, whatever is typed', () => {
  expect(partsOf('Fix (the) rate', ['(the)', 'RATE'])).toEqual(['Fix ', '(the)', ' ', 'rate', '']);
});
