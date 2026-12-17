// The Forge API contract (forge: src/docs/swagger.yaml). Nothing here is the UI's own invention.

export const STATIONS = ['intake', 'plan', 'build', 'review', 'deploy'] as const;
export type Station = (typeof STATIONS)[number];
export type RunStatus = 'requested' | 'running' | 'succeeded' | 'incomplete' | 'failed';
export const RISK_LEVELS = ['R0', 'R1', 'R2', 'R3'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export const TICKET_STATUSES = [
  'ready',
  'in_progress',
  'waiting',
  'done',
  'cancelled',
  'failed',
  'rolled_back',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_TYPES = ['feature', 'bug', 'chore', 'triage'] as const;
export type TicketType = (typeof TICKET_TYPES)[number];
export const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];

export type GateKind = 'plan_approval' | 'code_review';

/** The gate a ticket waits at. Decide it with PATCH /v1/gates/{id}. */
export interface OpenGate {
  id: string;
  kind: GateKind;
  created: string;
}

export const GATE_DECISIONS = ['approved', 'changes_requested', 'rejected'] as const;
export type GateDecision = (typeof GATE_DECISIONS)[number];

/** The body of PATCH /v1/gates/{id}. */
export interface DecideGate {
  status: GateDecision;
  /** Why. On a plan approval with changes requested, the next plan run's task carries it. */
  comment?: string;
}

/** A pull request of the ticket's latest succeeded build run. */
export interface PullRequest {
  repo: string;
  number: number;
  url: string;
  /** When forge saw it merged; left out until then. */
  merged?: string;
  /** GitHub's answer to the last failed merge; left out when there is none. */
  merge_error?: string;
}

export interface Risk {
  level: RiskLevel;
  reason?: string;
}

/** One run: an attempt of a station on the ticket. Its id is the run_id. */
export interface StationRecord {
  id: string;
  name: Station;
  status: RunStatus;
  attempt: number;
}

/** A ticket as the list returns it: without its runs. */
export interface TicketSummary {
  id: string;
  key: string;
  title: string;
  /** Markdown */
  description: string;
  type: TicketType;
  status: TicketStatus;
  origin: 'ui' | 'api' | 'mcp' | 'monitoring' | 'import';
  risk?: Risk;
  repositories: string[];
  tags: string[];
  priority?: Priority;
  dod: string[];
  project_id?: string;
  pipeline_id: string;
  /** The ticket owner */
  user_id: string;
  station: Station;
  /** Present only while the ticket waits at an open gate. */
  gate?: OpenGate;
  pull_requests?: PullRequest[];
  /** The ticket's place in its board column, lowest first. */
  rank: number;
  auto_approve: boolean;
  config_version: number | null;
  /** ISO date-time */
  created: string;
  modified: string;
}

export interface Ticket extends TicketSummary {
  stations: StationRecord[];
  /** The artifacts the ticket's runs produced, its plans among them. */
  artifacts?: Artifact[];
}

/** The body of POST /v1/tickets. */
export interface CreateTicket {
  title: string;
  description: string;
  type?: TicketType;
  origin: TicketSummary['origin'];
  risk?: Risk;
  repositories: string[];
  tags?: string[];
  priority?: Priority;
  dod: string[];
  /** `ready` saves it to the backlog; `in_progress` (forge's default) starts the pipeline. */
  status?: 'ready' | 'in_progress';
}

/** The body of PATCH /v1/tickets/{id}: at least one field. A refused change saves nothing. */
export interface UpdateTicket {
  title?: string;
  description?: string;
  type?: TicketType;
  /** Lowering the level needs a reason. */
  risk?: Risk;
  repositories?: string[];
  tags?: string[];
  priority?: Priority;
  dod?: string[];
  rank?: number;
  /** `in_progress` starts a backlog ticket; `cancelled` cancels a ticket. */
  status?: 'in_progress' | 'cancelled';
}

export interface Health {
  status: 'ok' | 'degraded';
  dependencies: { name: string; status: 'healthy' | 'unhealthy' }[];
}

export const ARTIFACT_TYPES = ['plan', 'design', 'data', 'link'] as const;
export type ArtifactType = (typeof ARTIFACT_TYPES)[number];
export const ARTIFACT_SORTS = ['-created', 'created', '-modified', 'modified'] as const;
export type ArtifactSort = (typeof ARTIFACT_SORTS)[number];

/** A reference to a resource. Forge stores the reference, never the content. */
export interface Artifact {
  id: string;
  type: ArtifactType;
  name: string;
  /** Unique, and compared as sent. */
  url: string;
  /** Who created it */
  user_id: string;
  created: string;
  modified: string;
}

/** The body of POST /v1/artifacts. */
export type CreateArtifact = Pick<Artifact, 'type' | 'name' | 'url'>;

// ---- people ----

/** Least to most: each role can do what the one before it can, and more. */
export const ROLES = ['viewer', 'member', 'approver', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | 'tickets:write'
  | 'tickets:delete'
  | 'gates:decide'
  | 'risks:ungate'
  | 'artifacts:write'
  | 'artifacts:delete'
  | 'users:manage';

/** `invited` until the first sign-in; `disabled` people were removed and cannot sign in. */
export type UserStatus = 'invited' | 'active' | 'disabled';

export interface User {
  id: string;
  email: string;
  /** As Google has it; left out until the first sign-in. */
  name?: string;
  role: Role;
  status: UserStatus;
  /** The email of who invited them; left out for the admins forge is deployed with. */
  invited_by?: string;
  created: string;
  modified: string;
}

/** Who is signed in, and what their role lets them do besides reading. */
export interface Me extends Pick<User, 'id' | 'email' | 'name' | 'role'> {
  permissions: Permission[];
}

/** The body of POST /v1/users. */
export type InviteUser = Pick<User, 'email' | 'role'>;

/** The body of PATCH /v1/users/{id}: at least one field. */
export interface UpdateUser {
  role?: Role;
  status?: 'active' | 'disabled';
}

export interface Page<T> {
  metadata: { limit: number; page: number; total: number };
  data: T[];
}
