/** A new ticket as it is typed: every field as text, as `toCreateTicket` takes it, but the tags. */
export interface TicketDraft {
  title: string;
  description: string;
  dod: string;
  type: string;
  priority: string;
  risk: string;
  reason: string;
  /** The login of the GitHub organization picked for it; '' while none is. */
  organization: string;
  tags: string[];
  /** The tag being typed. */
  tag: string;
  tagProblem: string;
}

export const BLANK_DRAFT: TicketDraft = {
  title: '',
  description: '',
  dod: '',
  type: '',
  priority: '',
  risk: '',
  reason: '',
  organization: '',
  tags: [],
  tag: '',
  tagProblem: '',
};

/** The longest tag forge's contract takes. */
export const TAG_MAX: number = 100;
export const isTagTooLong = (tag: string): boolean => tag.length > TAG_MAX;

/** The tags in what a person typed, each once. Forge takes any text as a tag, and finds it as it is. */
export const tagsIn = (text: string): string[] => [
  ...new Set(
    text
      .split(/[\n,]/)
      .map((tag) => tag.trim())
      .filter(Boolean),
  ),
];

/**
 * The draft after `text` was typed in its tag field. What a comma ends becomes a tag, and with `all`
 * the rest does too; one that is too long stays in the field to be fixed.
 */
export function withTags(draft: TicketDraft, text: string, all: boolean = false): TicketDraft {
  const parts: string[] = text.split(',');
  const rest: string = all ? '' : (parts.pop() ?? '').trimStart();
  const tags: string[] = [...draft.tags];
  const wrong: string[] = [];
  let problem: string = '';
  for (const tag of tagsIn(parts.join(','))) {
    if (isTagTooLong(tag)) wrong.push(tag);
    else if (tags.includes(tag)) problem ||= `“${tag}” is already added`;
    else tags.push(tag);
  }

  if (wrong.length) problem = `Keep a tag to ${TAG_MAX} characters`;

  return { ...draft, tags, tag: [...wrong, rest].filter(Boolean).join(', '), tagProblem: problem };
}

/** The fields of the form the next step can ask for. */
export type DraftField = 'title' | 'description' | 'dod' | 'organization';

const STEPS: Record<DraftField, string> = {
  title: 'What should the factory build?',
  description: 'Describe the change',
  dod: 'How will we know it’s done?',
  organization: 'Which GitHub organization is it for?',
};

const hasNoCriteria = (dod: string): boolean => !dod.replace(/^\s*[-*•]\s*/gm, '').trim();
const isUnpicked = (organization?: string): boolean => organization === '';

/**
 * The field the draft still needs first, or undefined when forge would take it. `organization`
 * is the one it is for: '' when one has to be picked, and undefined when there is no choice.
 */
export function missingField(draft: TicketDraft, organization?: string): DraftField | undefined {
  if (!draft.title.trim()) return 'title';
  if (!draft.description.trim()) return 'description';
  if (hasNoCriteria(draft.dod)) return 'dod';
  if (isUnpicked(organization)) return 'organization';

  return undefined;
}

/** What the draft still needs before forge would take it, said as the form's one line. */
export function nextStep(draft: TicketDraft, organization?: string): string | undefined {
  const field: DraftField | undefined = missingField(draft, organization);
  const step: string | undefined = field && STEPS[field];

  return step;
}
