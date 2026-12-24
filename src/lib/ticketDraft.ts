/** A new ticket as it is typed: every field as text, as `toCreateTicket` takes it, but the tags. */
export interface TicketDraft {
  title: string;
  description: string;
  dod: string;
  type: string;
  priority: string;
  risk: string;
  reason: string;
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
  tags: [],
  tag: '',
  tagProblem: '',
};

/** The longest tag forge's contract takes. */
export const TAG_MAX: number = 100;
const TAG = /^[\p{L}\p{M}\p{N}]+(-[\p{L}\p{M}\p{N}]+)*$/u;

function tagProblem(tag: string): string {
  if (!TAG.test(tag)) return 'Use letters, numbers and dashes';
  return tag.length > TAG_MAX ? `Keep a tag to ${TAG_MAX} characters` : '';
}

/**
 * The draft after `text` was typed in its tag field. What a comma ends becomes a tag, lowercase with
 * dashes for spaces, and with `all` the rest does too; a wrong one stays in the field to be fixed.
 */
export function withTags(draft: TicketDraft, text: string, all: boolean = false): TicketDraft {
  const parts: string[] = text.split(',');
  const rest: string = all ? '' : (parts.pop() ?? '').trimStart();
  const tags: string[] = [...draft.tags];
  const wrong: string[] = [];
  let problem: string = '';
  for (const part of parts.map((p) => p.trim()).filter(Boolean)) {
    const tag: string = part.replace(/^#+/, '').toLowerCase().replace(/\s+/g, '-');
    const isWrong: string = tagProblem(tag);
    if (isWrong) wrong.push(part);
    else if (tags.includes(tag)) problem ||= `“${tag}” is already added`;
    else tags.push(tag);
    problem = isWrong || problem;
  }

  return { ...draft, tags, tag: [...wrong, rest].filter(Boolean).join(', '), tagProblem: problem };
}

/** What the draft still needs before forge would take it, said as the form's one line. */
export function nextStep(draft: TicketDraft): string | undefined {
  if (!draft.title.trim()) return 'What should the factory build?';
  if (!draft.description.trim()) return 'Describe the change';
  if (!draft.dod.replace(/^\s*[-*•]\s*/gm, '').trim()) return 'How will we know it’s done?';

  return undefined;
}
