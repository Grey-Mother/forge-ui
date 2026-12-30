// What the wall says of the last days. Forge counts; this only puts it into words.
import type { Stats } from '../api/types';
import { duration, money, plural } from '../lib/format';
import { STATION_LABEL } from '../lib/pipeline';
import type { Numbers } from './screens';

export function numbersOf({ spend, shipped, stations }: Stats): Numbers {
  const total: number = spend.reduce((sum, { cost_usd }) => sum + cost_usd, 0);
  const most: number = Math.max(0, ...spend.map(({ cost_usd }) => cost_usd)) || 1;
  const timeOf = ({ agent_ms, person_ms }: Stats['stations'][number]): number =>
    agent_ms + person_ms;
  const [slowest] = stations.toSorted((a, b) => timeOf(b) - timeOf(a));
  const longest: number = slowest ? timeOf(slowest) : 0;
  const days: string = plural(spend.length, 'day');

  return {
    today: money(spend.at(-1)?.cost_usd ?? 0),
    days: spend.map(({ cost_usd }) => cost_usd / most),
    total: `${money(total)} in ${days}`,
    period: `tickets in ${days}`,
    shipped: String(shipped),
    slowest:
      slowest && longest
        ? {
            name: STATION_LABEL[slowest.station],
            time: duration(longest),
            split: `Agents ${duration(slowest.agent_ms)}, people ${duration(slowest.person_ms)}`,
          }
        : undefined,
    rooms: stations
      .filter((s) => timeOf(s) > 0)
      .map((s) => ({
        name: STATION_LABEL[s.station],
        agents: s.agent_ms / longest,
        people: s.person_ms / longest,
      })),
  };
}
