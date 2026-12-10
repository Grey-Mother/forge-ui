// Types follow the Forge API contract (forge: src/docs/swagger.yaml) where the two overlap.
// Fields the board added on top (part, who, prio, plan, comments…) sit alongside.

// ---- Forge API contract ----
export const STATIONS = ['intake', 'plan', 'build', 'review', 'deploy'] as const;
export type Station = (typeof STATIONS)[number];
export type RunStatus = 'requested' | 'running' | 'succeeded' | 'incomplete' | 'failed';
export const RISK_LEVELS = ['R0', 'R1', 'R2', 'R3'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export type TicketStatus =
  'ready' | 'in_progress' | 'waiting' | 'done' | 'cancelled' | 'failed' | 'rolled_back';

/** One run: an attempt of a station on the ticket. Its id is the run_id. */
export interface StationRecord {
  id: string;
  name: Station;
  status: RunStatus;
  attempt: number;
}

// ---- Board ----
export const COLUMN_IDS = ['ready', 'plan', 'doing', 'review', 'done'] as const;
export type ColumnId = (typeof COLUMN_IDS)[number];
export const PRIORITIES = ['high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];
export type PlanState = 'running' | 'ready' | 'failed';

export interface PlanCheck {
  name: string;
  pass: boolean;
  notes?: string;
}

/** A ticket as it is stored. */
export interface StoredTicket {
  id: string;
  num?: number;
  title: string;
  desc?: string;
  part?: string;
  /** Assignee name, or empty. */
  who?: string;
  col: ColumnId;
  prio?: Priority | '';
  /** Lower sits higher in its column. */
  order: number;
  pr?: string;
  /** Links to designs: the `url`s of `Design` documents. */
  refs?: string[];
  /** True while Claude is working the ticket. */
  claude?: boolean;
  plan?: string;
  planState?: PlanState;
  planAt?: number;
  planChecks?: PlanCheck[];
  approved?: boolean;
  /** The review agent's notes on the latest PR. */
  review?: string;
  designUpdate?: string;
  designApplied?: boolean;
  deployedAt?: number;
  risk?: RiskLevel;
  /** Earlier attempts of a station that did not succeed, per station. */
  retries?: Partial<Record<Station, number>>;
  createdAt: number;
  updatedAt: number;
}

/** A ticket as the API returns it: stored fields plus where it is in the pipeline. */
export interface Ticket extends StoredTicket {
  status: TicketStatus;
  station: Station;
  stations: StationRecord[];
}

export interface Design {
  id: string;
  name: string;
  url: string;
  createdAt: number;
}

export interface PlanComment {
  id: string;
  /** The ticket's id. */
  ticket: string;
  /** The plan line it is on; empty for the whole plan. */
  quote: string;
  text: string;
  by: string;
  at: number;
  resolved: boolean;
}

/** The team's prompt for a step's main agent. The document id is the step: plan, build, review, deploy. */
export interface AgentPrompt {
  id: string;
  /** Empty or missing means the default prompt. */
  prompt?: string;
  updatedAt: number;
  /** The `slack` document holds where the deploy step posts instead of a prompt. */
  channel?: string;
  name?: string;
}

export const LOOP_IDS = ['plan', 'build', 'review', 'deploy'] as const;
export type LoopId = (typeof LOOP_IDS)[number];

/** An agent the team added to a loop; it checks the main agent's work. */
export interface LoopAgent {
  id: string;
  loop: LoopId;
  name: string;
  prompt: string;
  order: number;
  on: boolean;
  createdAt: number;
  updatedAt?: number;
}

export interface Part {
  id: string;
  name: string;
  color: string;
}

export interface Person {
  id: string;
  name: string;
}

/** Every collection the UI reads, by name. `tickets` is listed with its pipeline fields. */
export interface Collections {
  tickets: Ticket;
  designs: Design;
  planComments: PlanComment;
  agents: AgentPrompt;
  loopAgents: LoopAgent;
  parts: Part;
  people: Person;
}
export type CollectionName = keyof Collections;

/** What is stored: a ticket's pipeline fields are worked out on read, not saved. */
export type Database = {
  [K in CollectionName]: K extends 'tickets' ? StoredTicket[] : Collections[K][];
};
