import type { Me, TokenAccess } from '../api/types';

export const ACCESS_NAME: Record<TokenAccess, string> = {
  read: 'Read only',
  write: 'Read and write',
  approve: 'Read, write and approve',
};

export const ACCESS_DOES: Record<TokenAccess, string> = {
  read: 'See the board, tickets, runs, plans and artifacts.',
  write: 'Also create, edit and start tickets, and add artifacts. Starting one spends money.',
  approve:
    'Also decide gates as you. Approving a code review merges its pull requests. Claude Code asks you before each decision; other clients may not.',
};

/** What a person's own role lets their tokens do. */
export const accessFor = ({ permissions }: Me): TokenAccess[] => [
  'read',
  ...(permissions.includes('tickets:write') ? (['write'] as const) : []),
  ...(permissions.includes('gates:decide') ? (['approve'] as const) : []),
];

/** Never approve: it can merge code, so a person has to pick that themselves. */
export const defaultAccess = (choices: TokenAccess[]): TokenAccess =>
  choices.includes('write') ? 'write' : 'read';
