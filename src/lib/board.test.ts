import { describe, expect, it } from 'vitest';
import type { Station, StationRecord, TicketStatus, TicketSummary } from '../api/types';
import { columnOf, countBy, isClosed, matchesFilter } from './board';
import { stationSteps } from './pipeline';

const ticket = (over: Partial<TicketSummary> = {}): TicketSummary => ({
  id: 't1',
  key: 'GM-007',
  title: 'Rate limit the API',
  description: 'Limit every public endpoint.',
  type: 'triage',
  status: 'ready',
  origin: 'ui',
  repositories: ['example/api'],
  tags: ['api'],
  dod: ['Done'],
  pipeline_id: 'p1',
  user_id: 'maya',
  station: 'intake',
  auto_approve: false,
  config_version: 1,
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
  ...over,
});

describe('columnOf', () => {
  it.each<[Station, TicketStatus, string]>([
    ['intake', 'ready', 'backlog'],
    ['plan', 'in_progress', 'plan'],
    ['plan', 'waiting', 'plan'],
    ['build', 'in_progress', 'build'],
    ['review', 'waiting', 'review'],
    ['deploy', 'done', 'done'],
    // Forge can finish a ticket and leave its station at review.
    ['review', 'done', 'done'],
    // A closed ticket stays in the column of the station it stopped at.
    ['build', 'failed', 'build'],
    ['plan', 'cancelled', 'plan'],
  ])('%s + %s is in %s', (station, status, column) => {
    expect(columnOf({ station, status })).toBe(column);
  });

  it('knows which tickets left the factory without shipping', () => {
    expect(
      (['cancelled', 'failed', 'rolled_back'] as const).every((status) => isClosed({ status })),
    ).toBe(true);
    expect(
      (['ready', 'in_progress', 'waiting', 'done'] as const).some((status) => isClosed({ status })),
    ).toBe(false);
  });
});

describe('filters', () => {
  it('matches owner, tag and search text', () => {
    const t = ticket();
    expect(matchesFilter(t, { user: 'maya', tag: 'api', q: 'RATE' })).toBe(true);
    expect(matchesFilter(t, { q: 'gm-007' })).toBe(true);
    expect(matchesFilter(t, { user: 'theo' })).toBe(false);
    expect(matchesFilter(t, { tag: 'web' })).toBe(false);
    expect(matchesFilter(t, { q: 'webhook' })).toBe(false);
  });

  it('counts values, most used first', () => {
    const tickets = [
      ticket({ tags: ['api', 'web'] }),
      ticket({ tags: ['web'] }),
      ticket({ tags: [] }),
    ];
    expect(countBy(tickets, (t) => t.tags)).toEqual([
      ['web', 2],
      ['api', 1],
    ]);
  });
});

describe('stationSteps', () => {
  const states = (t: Parameters<typeof stationSteps>[0]) => stationSteps(t).map((s) => s.state);
  const run = (name: Station, status: StationRecord['status'], attempt = 1): StationRecord => ({
    id: `${name}-${attempt}`,
    name,
    status,
    attempt,
  });

  it.each<[string, Station, TicketStatus, string[]]>([
    ['backlog', 'intake', 'ready', ['succeeded', 'pending', 'pending', 'pending', 'pending']],
    [
      'an agent working',
      'build',
      'in_progress',
      ['succeeded', 'succeeded', 'running', 'pending', 'pending'],
    ],
    [
      'waiting for a person',
      'review',
      'waiting',
      ['succeeded', 'succeeded', 'succeeded', 'waiting', 'pending'],
    ],
    ['done', 'deploy', 'done', ['succeeded', 'succeeded', 'succeeded', 'succeeded', 'succeeded']],
    [
      'done with the station left at review',
      'review',
      'done',
      ['succeeded', 'succeeded', 'succeeded', 'succeeded', 'succeeded'],
    ],
    [
      'cancelled at plan',
      'plan',
      'cancelled',
      ['succeeded', 'cancelled', 'pending', 'pending', 'pending'],
    ],
    [
      'failed at build',
      'build',
      'failed',
      ['succeeded', 'succeeded', 'failed', 'pending', 'pending'],
    ],
  ])('reads %s from the station and status alone', (_, station, status, want) => {
    expect(states({ station, status })).toEqual(want);
  });

  it("shows each station's latest run when the ticket comes with its runs", () => {
    const steps = stationSteps({
      station: 'build',
      status: 'in_progress',
      stations: [run('plan', 'succeeded'), run('build', 'failed'), run('build', 'requested', 2)],
    });
    expect(steps.map((s) => s.state)).toEqual([
      'succeeded',
      'succeeded',
      'requested',
      'pending',
      'pending',
    ]);
    expect(steps[2]).toMatchObject({ station: 'build', attempt: 2 });
  });

  it('marks a station with no run as skipped (an R0 ticket goes straight to build)', () => {
    expect(
      states({ station: 'build', status: 'in_progress', stations: [run('build', 'running')] }),
    ).toEqual(['succeeded', 'skipped', 'running', 'pending', 'pending']);
  });

  it('waits for a person even though the last run succeeded', () => {
    expect(
      states({ station: 'plan', status: 'waiting', stations: [run('plan', 'succeeded')] })[1],
    ).toBe('waiting');
  });
});
