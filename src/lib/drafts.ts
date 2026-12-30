import { useSyncExternalStore } from 'react';
import { NO_DRAFT, type EditDraft, type PlanDraft } from './planComments';
import { BLANK_DRAFT, type TicketDraft } from './ticketDraft';
import { NO_SCREENS_DRAFT, type ScreensDraft } from './uiCheck';

/** Half-written words, by what they belong to. */
interface Drafts {
  ticket: TicketDraft;
  /** What is typed about a ticket's plan, by the ticket: a newer plan must not hide it. */
  plans: Partial<Record<string, PlanDraft>>;
  /** The changes asked for at a gate, by the gate. */
  changes: Partial<Record<string, string>>;
  /** The comments typed at Check the UI, by the gate. */
  screens: Partial<Record<string, ScreensDraft>>;
  /** Unsaved edits of artifacts, by the artifact. */
  artifacts: Partial<Record<string, ArtifactEdit>>;
}

export interface ArtifactEdit {
  name: string;
  text: string;
  /** The version it was written from: when the artifact last changed by then. */
  modified: string;
}

const NONE: Drafts = { ticket: BLANK_DRAFT, plans: {}, changes: {}, screens: {}, artifacts: {} };
const listeners: Set<() => void> = new Set();
// NOTE: outside the pages, so leaving the board keeps them. In memory only: signing out loads the
// app anew, and the next person finds none.
let drafts: Drafts = NONE;

function change(next: Partial<Drafts>): void {
  drafts = { ...drafts, ...next };
  listeners.forEach((l) => l());
}

export const dropDrafts = (): void => change(NONE);

export const editTicketDraft = (edit: (draft: TicketDraft) => TicketDraft): void =>
  change({ ticket: edit(drafts.ticket) });

export const planDraftOf = (ticketId: string): PlanDraft => drafts.plans[ticketId] ?? NO_DRAFT;

export const editPlanDraft =
  (ticketId: string): EditDraft =>
  (edit) => {
    const before: PlanDraft = planDraftOf(ticketId);
    const edited: PlanDraft = edit(before);
    change({ plans: { ...drafts.plans, [ticketId]: edited } });
  };

export const writeChanges = (gateId: string, text: string): void =>
  change({ changes: { ...drafts.changes, [gateId]: text } });

export const editScreensDraft = (
  gateId: string,
  edit: (draft: ScreensDraft) => ScreensDraft,
): void => {
  const edited: ScreensDraft = edit(drafts.screens[gateId] ?? NO_SCREENS_DRAFT);
  change({ screens: { ...drafts.screens, [gateId]: edited } });
};

export const dropScreensDraft = (gateId: string): void =>
  change({ screens: { ...drafts.screens, [gateId]: undefined } });

/** Keeps an artifact's edit, or with none lets it go. */
export const editArtifact = (id: string, edit?: ArtifactEdit): void =>
  change({ artifacts: { ...drafts.artifacts, [id]: edit } });

/** Lets a saved edit go. What was typed since the save began stays, now written from what was saved. */
export function settleArtifact(id: string, saved: ArtifactEdit, modified: string): void {
  const kept: ArtifactEdit | undefined = drafts.artifacts[id];
  editArtifact(id, kept && kept !== saved ? { ...kept, modified } : undefined);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

export const useDrafts = (): Drafts => useSyncExternalStore(subscribe, () => drafts);
