import type { RunEvent } from '../api/types';
import { plural } from './format';

/** A line of a run's log: an event, or in Short the count of the tool calls between two. */
export type LogLine = RunEvent | { type: 'tools'; seq: number; text: string };

type ToolKind = 'read' | 'edited' | 'commands' | 'searches' | 'other';

const KIND_OF_TOOL: Map<string, ToolKind> = new Map([
  ['read', 'read'],
  ['edit', 'edited'],
  ['write', 'edited'],
  ['patch', 'edited'],
  ['shell', 'commands'],
  ['grep', 'searches'],
  ['glob', 'searches'],
]);

const isOne = (count: number): boolean => count === 1;
const isSome = (count: number): boolean => count > 0;
const isTool = (event: RunEvent): boolean => event.type === 'tool';

// NOTE: in the order they are written on the line.
const COUNTED: Record<ToolKind, (count: number) => string> = {
  read: (count) => `${plural(count, 'file')} read`,
  edited: (count) => `${count} edited`,
  commands: (count) => plural(count, 'command'),
  searches: (count) => (isOne(count) ? '1 search' : `${count} searches`),
  other: (count) => `${count} other`,
};

/** The first word of a tool's text is the tool's name. */
function kindOf({ text }: RunEvent): ToolKind {
  const [tool = ''] = text.split(' ', 1);
  const kind: ToolKind = KIND_OF_TOOL.get(tool) ?? 'other';

  return kind;
}

function counted(tools: RunEvent[]): LogLine {
  const kinds: ToolKind[] = tools.map(kindOf);
  const text: string = (Object.keys(COUNTED) as ToolKind[])
    .map((kind) => ({ kind, count: kinds.filter((each) => each === kind).length }))
    .filter(({ count }) => isSome(count))
    .map(({ kind, count }) => COUNTED[kind](count))
    .join(', ');

  const line: LogLine = { type: 'tools', seq: tools[0]!.seq, text };

  return line;
}

/** Steps and errors, with the tool calls between them as one line of counts. */
export function shortLines(events: RunEvent[]): LogLine[] {
  const lines: LogLine[] = [];
  let tools: RunEvent[] = [];
  const close = (): void => {
    if (tools.length) lines.push(counted(tools));
    tools = [];
  };

  for (const event of events) {
    if (isTool(event)) {
      tools.push(event);
    } else {
      close();
      lines.push(event);
    }
  }
  close();

  return lines;
}
