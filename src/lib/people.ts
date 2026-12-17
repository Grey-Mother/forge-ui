import { isConflict } from '../api';
import { ROLES, type Role, type User } from '../api/types';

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

  return below ? `Does what ${aRole(below)} does. ${ROLE_DOES[role]}` : ROLE_DOES[role];
}

/** What to call a person: their name once they signed in, their email until then. */
export const nameOf = ({ name, email }: Pick<User, 'name' | 'email'>): string => name ?? email;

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
const EMAIL: RegExp = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export const isEmail = (text: string): boolean => EMAIL.test(text);

/**
 * The addresses in a text as people paste it: with commas, semicolons, spaces or line breaks
 * between them, and "Maya Cohen <maya@example.com>" as mail apps copy it. Each once, in lower case.
 */
export function readEmails(text: string): string[] {
  const bare: string = text.replace(/"[^"]*"/g, ' ').replace(/[^,;\n<]*<([^<>]*)>/g, ' $1 ');
  const parts: string[] = bare.toLowerCase().split(/[\s,;]+/);
  const emails: string[] = [...new Set(parts.filter(Boolean))];

  return emails;
}

/** How inviting one address went. `user` is who has that address in forge now, when it is known. */
export interface InviteOutcome {
  email: string;
  kind: 'invited' | 'taken' | 'failed';
  user?: User;
  /** Forge's reason, when it refused. */
  message?: string;
}
