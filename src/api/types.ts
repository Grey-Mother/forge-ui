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
  auto_approve: boolean;
  config_version: number | null;
  /** ISO date-time */
  created: string;
  modified: string;
}

export interface Ticket extends TicketSummary {
  stations: StationRecord[];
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
}

export interface Health {
  status: 'ok' | 'degraded';
  dependencies: { name: string; status: 'healthy' | 'unhealthy' }[];
}
