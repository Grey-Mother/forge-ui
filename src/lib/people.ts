import { isConflict } from '../api';
import { ROLES, type Role, type User } from '../api/types';

export const isActive = ({ status }: User): boolean => status === 'active';
export const isInvited = ({ status }: User): boolean => status === 'invited';
export const isRemoved = ({ status }: User): boolean => status === 'disabled';
export const isAdmin = ({ role }: User): boolean => role === 'admin';

/** What to say of a failure that gives no reason. */
export const NO_REASON: string = 'It did not work.';

/** What each role adds to the one before it. */
export const ROLE_DOES: Record<Role, string> = {
  viewer: 'Sees everything. Can’t change anything.',
  member: 'Also creates, edits, starts and cancels tickets, and adds artifacts.',
  approver: 'Also approves or rejects plans and code, and can set a risk that skips approval.',
  admin: 'Also deletes tickets and artifacts, invites people and changes their access.',
};

export const ROLE_NAME: Record<Role, string> = {
  viewer: 'Viewer',
  member: 'Member',
  approver: 'Approver',
  admin: 'Admin',
};

/** The role with its article, to end a sentence: "a Member", "an Approver". */
export const aRole = (role: Role): string =>
  `${/^[ae]/.test(role) ? 'an' : 'a'} ${ROLE_NAME[role]}`;

/** What a role does when the others are not next to it to compare with. */
export function fullRole(role: Role): string {
  const below: Role | undefined = ROLES[ROLES.indexOf(role) - 1];
  const full: string = below
    ? `Does what ${aRole(below)} does. ${ROLE_DOES[role]}`
    : ROLE_DOES[role];

  return full;
}

type Named = Pick<User, 'nickname' | 'name' | 'email'>;

/** What to call a person: their nickname, else their Google name, else their email. */
export const nameOf = ({ nickname, name, email }: Named): string => nickname ?? name ?? email;

/** The name with the email, where it must be clear who is meant. */
export function fullNameOf(person: Named): string {
  const name: string = nameOf(person);

  return name === person.email ? name : `${name} (${person.email})`;
}

/**
 * A name as it looks: without what the screen does not show.
 * ponytail: look-alike letters of other alphabets still differ; Unicode's confusables table would catch them.
 */
const looksOf = (name: string): string =>
  name
    .normalize('NFKC')
    .replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** The longest nickname forge takes. */
export const MAX_NICKNAME: number = 50;

/**
 * What to call each person, by email. A name that is also someone else's, even one they go by a
 * nickname instead of, gets the email with it, so nobody passes for another.
 */
export function namesByEmail(people: Named[]): Map<string, string> {
  const uses: Map<string, number> = new Map();
  for (const person of people) {
    const own: Set<string> = new Set([nameOf(person), person.name ?? ''].map(looksOf));
    for (const name of own) uses.set(name, (uses.get(name) ?? 0) + 1);
  }

  const names: Map<string, string> = new Map(
    people.map((person) => {
      const name: string = nameOf(person);
      const isShared: boolean = uses.get(looksOf(name)) !== 1;

      return [person.email, isShared ? fullNameOf(person) : name];
    }),
  );

  return names;
}

/**
 * Why forge did not change someone's access, in plain words. It refuses a change to the admins it
 * is deployed with, and to the person who asks, which the page does not offer.
 */
export const accessRefusal = (error: Error, { email }: Pick<User, 'email'>): string =>
  isConflict(error) && error.message.includes('ADMIN_EMAILS')
    ? `${email} is a permanent admin. This is set on the server: take them out of ADMIN_EMAILS first, then change them here.`
    : error.message;

/** The longest email forge takes. */
export const MAX_EMAIL: number = 100;
// NOTE: forge's own check, plus a dot in the domain, so what it always refuses is said in the form.
const EMAIL: RegExp =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export const isEmail = (text: string): boolean => EMAIL.test(text);

/** What looks like an address in a person's name, without the quotes or brackets around it. */
function addressesIn(name: string): string {
  const parts: string[] = name.split(/[\s,;"'()[\]]+/);
  const found: string[] = parts.filter((part) => /.@./.test(part));
  const spaced: string = ` ${found.join(' ')} `;

  return spaced;
}

/**
 * The addresses in a text as people paste it: with commas, semicolons, spaces or line breaks
 * between them, and "Maya Cohen <maya@example.com>" as mail apps copy it. Each once, in lower case.
 * Only names are left out: what may be an address stays, for the form to check.
 */
export function readEmails(text: string): string[] {
  const bare: string = text
    // NOTE: quoted text is a name only in front of an address; otherwise it is what was pasted.
    .replace(/"([^"]*)"(\s*<)?/g, (_, quoted: string, opening?: string) =>
      opening ? `${addressesIn(quoted)}<` : ` ${quoted} `,
    )
    .replace(
      /([^,;\n<]*)<([^<>]*)>/g,
      (_, name: string, address: string) => `${addressesIn(name)}${address} `,
    );

  const parts: string[] = bare.toLowerCase().split(/[\s,;]+/);
  const emails: string[] = [...new Set(parts.filter(Boolean))];

  return emails;
}

/**
 * How inviting one address went; `unsure` when forge's answer never came. `user` is who has that
 * address in forge now, when it is known.
 */
export interface InviteOutcome {
  email: string;
  kind: 'invited' | 'taken' | 'failed' | 'unsure';
  user?: User;
  /** Forge's reason, when it refused. */
  message?: string;
}

export const wasInvited = ({ kind }: InviteOutcome): boolean => kind === 'invited';
export const isTaken = ({ kind }: InviteOutcome): boolean => kind === 'taken';
export const isUnsure = ({ kind }: InviteOutcome): boolean => kind === 'unsure';
const hasFailed = ({ kind }: InviteOutcome): boolean => kind === 'failed';

/** Whether the address is worth sending again, corrected or not. */
export const canRetry = (outcome: InviteOutcome): boolean =>
  hasFailed(outcome) || isUnsure(outcome);
