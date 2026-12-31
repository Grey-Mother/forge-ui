import { DAY_MS } from './format';
import { invalidIf, type Invalid } from '../components/Field';
import type { ArtifactSummary, ArtifactType, CreateArtifact } from '../api/types';
import type { TextArtifactType } from '../api/types';
import { ARTIFACT_TYPES, TEXT_ARTIFACT_TYPES } from '../api/types';

export const ARTIFACT_LABEL: Record<ArtifactType, string> = {
  plan: 'Plan',
  design: 'Design',
  data: 'Data',
  link: 'Link',
  image: 'Image',
};

export const ARTIFACT_COLOR: Record<ArtifactType, string> = {
  plan: 'var(--color-plan)',
  design: 'var(--artifact-design)',
  data: 'var(--color-ok)',
  link: 'var(--artifact-link)',
  image: 'var(--color-claude)',
};

export const isArtifactType = (v: unknown): v is ArtifactType =>
  (ARTIFACT_TYPES as readonly unknown[]).includes(v);

/** A type whose content a person can write and edit here. */
export const isTextType = (v: unknown): v is TextArtifactType =>
  (TEXT_ARTIFACT_TYPES as readonly unknown[]).includes(v);

/** A link a browser can open. `s3://` cannot be. */
export const openable = (url: string) => /^https?:\/\//.test(url);

// A presigned S3 link carries its signature in the query, and stops working when it expires.
const PRESIGNED = /[?&](X-Amz-Signature|X-Amz-Credential|X-Amz-Expires|AWSAccessKeyId|Signature)=/i;

// NOTE: forge takes up to 1 MB of content
export const MAX_CONTENT = 1_048_576;

/** The form's text as the body of POST /v1/artifacts, or what is wrong with it. */
export function toCreateArtifact(form: Record<string, string>): CreateArtifact | Invalid {
  const name = form.name?.trim() ?? '';
  const content = form.content?.trim() ?? '';
  const type = form.type;
  const link = type === 'link';
  const invalid = invalidIf({
    ...(!isTextType(type) && { type: 'Pick a type.' }),
    ...(!name && { name: 'Give it a name.' }),
    ...(name.length > 300 && { name: 'The name can be at most 300 characters.' }),
    ...(!content && { content: link ? 'Paste its link.' : 'Write or paste its content.' }),
    ...(content.length > MAX_CONTENT && { content: 'The content can be at most 1 MB.' }),
    ...(link &&
      content &&
      !/^(https|http|s3):\/\/\S+$/.test(content) && {
        content: 'A link must start with https://, http:// or s3://.',
      }),
    ...(link &&
      PRESIGNED.test(content) && {
        content: 'That is a presigned link, which expires. Use the permanent link.',
      }),
  });
  if (invalid) return invalid;
  // NOTE: no problem means isTextType held above.
  return { type: type as TextArtifactType, name, content };
}

const LONE_LINK = /^(https?|s3):\/\/\S+$/i;
const WEB_ADDRESS = /^([\w-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i;

/** The link a text is, `https://` added when it was left out. Nothing for any other text. */
export function linkIn(text: string): string | undefined {
  const trimmed: string = text.trim();
  if (LONE_LINK.test(trimmed)) return trimmed;
  return WEB_ADDRESS.test(trimmed) ? `https://${trimmed}` : undefined;
}

const SURE_LINK = /^((https?|s3):\/\/|www\.|([\w-]+\.)+[a-z]{2,}\/)\S+$/i;
/** Whether a text is surely a link: `README.md`, with no path, may as well be a file's name. */
export const isLink = (text: string): boolean => SURE_LINK.test(text.trim());

function cellsOf(line: string, separator: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch: string = line[i]!;
    if (ch === '"' && quoted && line[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (ch === '"') quoted = !quoted;
    else if (ch === separator && !quoted) {
      cells.push(cell.trim());
      cell = '';
    } else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

/** A CSV or TSV text as rows, its header first. Nothing when it is not a table. */
// ponytail: a quoted cell with a line break in it is read as no table; a CSV parser if data has them.
export function tableIn(text: string): string[][] | undefined {
  const lines: string[] = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2 || /^[#|[{]/.test(lines[0]!.trim())) return undefined;
  const separator: string = lines[0]!.includes('\t') ? '\t' : ',';
  const rows: string[][] = lines.map((line) => cellsOf(line, separator));
  const width: number = rows[0]!.length;
  return width > 1 && rows.every((row) => row.length === width) ? rows : undefined;
}

/** Whether a text is surely a table: a comma with a space after it, out of quotes, is prose. */
function isTable(text: string): boolean {
  const [head = []] = tableIn(text) ?? [];
  const isTsv: boolean = text.trimStart().split('\n')[0]!.includes('\t');
  const isProse: boolean = !isTsv && /, /.test(text.replace(/"[^"]*"/g, ''));
  return head.length > 0 && head.every(Boolean) && !isProse;
}

/** What a new artifact's text looks like: a link, a table, or else a plan. */
export function guessType(text: string): TextArtifactType | undefined {
  if (!text.trim()) return undefined;
  if (isLink(text)) return 'link';
  return isTable(text) ? 'data' : 'plan';
}

/** A name from the text itself: a link's address, or a plan's first heading. */
export function suggestName(text: string): string {
  const link: string | undefined = linkIn(text);
  if (!link) return /^#{1,3}\s+(.+)$/m.exec(text)?.[1]?.trim().slice(0, 90) ?? '';
  const address: string = link.replace(/^\w+:\/\/(www\.)?/i, '').replace(/\/?([?#].*)?$/, '');
  return address.length > 48 ? address.split('/')[0]! : address;
}

/** The user forge writes for an agent. */
const AGENT_USER = '*';
export const isAgent = ({ user_id }: Pick<ArtifactSummary, 'user_id'>): boolean =>
  user_id === AGENT_USER;
/** Who made it, by the name `nameOf` gives their email. */
export const authorOf = (
  artifact: Pick<ArtifactSummary, 'user_id'>,
  nameOf: (email: string) => string,
): string => (isAgent(artifact) ? 'Agent' : nameOf(artifact.user_id));

const midnight = (d: Date): number =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** The heading a time goes under in a list by day. A week starts on Sunday. */
export function dayOf(iso: string, now: Date = new Date()): string {
  const d: Date = new Date(iso);
  // NOTE: rounded, since a day the clocks change on is not 24 hours.
  const days: number = Math.round((midnight(now) - midnight(d)) / DAY_MS);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days <= now.getDay()) return 'This week';
  if (days <= now.getDay() + 7) return 'Last week';
  const month = (style: 'short' | 'long'): string => d.toLocaleDateString('en', { month: style });
  if (d.getFullYear() !== now.getFullYear()) return `${month('short')} ${d.getFullYear()}`;
  return d.getMonth() === now.getMonth() ? `Earlier in ${month('short')}` : month('long');
}
