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

/** `budget` opens instead of a run once the ticket's spend reaches its cap, at that run's station. */
export type GateKind = 'plan_approval' | 'ui_check' | 'code_review' | 'budget';

/** The gate a ticket waits at. Decide it with PATCH /v1/gates/{id}. */
export interface OpenGate {
  id: string;
  kind: GateKind;
  created: string;
}

export const GATE_DECISIONS = ['approved', 'changes_requested', 'rejected'] as const;
export type GateDecision = (typeof GATE_DECISIONS)[number];

/** What names a pull request; the repository is owner/name. */
export type PullRequestKey = Pick<PullRequest, 'repository' | 'number'>;

/** A gate the ticket came to. What a person decided is left out while it is open. */
export interface Gate extends OpenGate {
  status: 'open' | GateDecision;
  decided_by?: string;
  decided?: string;
  comment?: string;
  /** What an approved code review was for. Left out on any other gate, and by a forge up to 1.12.0. */
  pull_requests?: PullRequestKey[];
}

/** The body of PATCH /v1/gates/{id}. */
export interface DecideGate {
  status: GateDecision;
  /** Why. With changes requested, the task of the next plan or build run carries it. */
  comment?: string;
  /** Only with an approved code review: what to merge. Left out, forge merges them all. */
  pull_requests?: PullRequestKey[];
  /** Only with an approved plan that has tasks, where forge needs it: false builds it as one. */
  split?: boolean;
}

/** Where picked words are in the plan as this UI draws it: its parts, and the characters in their text. */
export interface PlanAnchor {
  from: number;
  start: number;
  until: number;
  end: number;
}

/** A comment on lines of a ticket's plan. */
export interface PlanComment {
  id: string;
  ticket_id: string;
  artifact_id: string;
  /** The `modified` of the plan it was written on. */
  version: string;
  /** Whether that is still the ticket's latest plan. */
  current: boolean;
  start_line: number;
  end_line: number;
  quote: string;
  /** The heading its first line is under. */
  section?: string;
  body: string;
  /** Left out on a comment that did not come from this UI. */
  anchor?: PlanAnchor;
  /** Who wrote it. */
  user_id: string;
  /** When it went to the plan agent, with the decision on `gate_id`; left out until then. */
  sent?: string;
  gate_id?: string;
  created: string;
  modified: string;
}

/** The body of POST /v1/tickets/{id}/plan-comments. Without a quote forge takes the lines' text. */
export type CreatePlanComment = Pick<
  PlanComment,
  'artifact_id' | 'version' | 'start_line' | 'end_line' | 'body' | 'anchor'
> & { quote?: string };

/** The body of PATCH /v1/tickets/{id}/plan-comments/{comment_id}. */
export type UpdatePlanComment = Pick<PlanComment, 'body'>;

/** GET /v1/tickets/{id}/plan-comments: all of them, the oldest first. */
export interface PlanCommentList {
  metadata: { total: number };
  data: PlanComment[];
}

/** `pending` from the moment a build succeeds until its checks finish; `none` when there are none. */
export type ChecksStatus = 'pending' | 'passed' | 'failed' | 'none';

/** The CI checks of a pull request, as forge last read them. */
export interface PullRequestChecks {
  status: ChecksStatus;
  /** The checks that failed; empty unless the status is `failed`. */
  failed: { name: string; url?: string }[];
}

/** A pull request of the ticket's latest succeeded build run. */
export interface PullRequest {
  /** owner/name, lower-cased */
  repository: string;
  number: number;
  url: string;
  /** When forge saw it merged; left out until then. */
  merged?: string;
  /** GitHub's answer to the last failed merge; left out when there is none. */
  merge_error?: string;
  /** Left out when forge never read them, as on an older ticket. */
  checks?: PullRequestChecks;
}

export interface Risk {
  level: RiskLevel;
  reason?: string;
}

/** What pays for a run: the AI plan of the ticket's creator, or `gateway`, LiteLLM. */
export type Payer = 'plan' | 'gateway';

/** Why the plan could not pay for this run, or for the one before it when this one is on LiteLLM. */
export type FallbackReason = 'no_token' | AiProblem;

/** One run: an attempt of a station on the ticket. Its id is the run_id. */
export interface RunSummary {
  id: string;
  station: Station;
  status: RunStatus;
  attempt: number;
  /** In US dollars; left out until the run's report sent one, and by a forge up to 1.3.0. */
  cost_usd?: number;
  /** Left out by a forge without AI plans, and on its older runs. */
  paid_by?: Payer;
  fallback_reason?: FallbackReason;
  created: string;
  /** When its agent reported it was running. */
  started?: string;
  finished?: string;
}

/** What a run used. Forge keeps only the fields that fit, so any may be missing. */
export interface RunUsage {
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  reasoning_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  cost?: number;
}

export type ReviewVerdict = 'approve' | 'request_changes' | 'comment';

/**
 * What forge checks of a run's result. The rest is the agent's own, so it may be anything, and so
 * may all of it on a run from before forge 1.1.
 */
export interface RunResult {
  artifacts?: Pick<Artifact, 'id' | 'type' | 'name'>[];
  pull_requests?: Pick<PullRequest, 'repository' | 'number' | 'url'>[];
  reviews?: { repository: string; number: number; verdict: ReviewVerdict }[];
  risk?: Risk;
  /** The tasks a plan proposes; left out when it is for one build. */
  parts?: unknown;
  [field: string]: unknown;
}

/** GET /v1/tickets/{id}/runs/{run_id}. A field without a value is left out. */
export interface Run extends RunSummary {
  ticket_id: string;
  /** Why it did not succeed. */
  error?: string;
  result?: RunResult;
  /** The agent's final message, in Markdown. */
  summary?: string;
  job_name?: string;
  usage?: RunUsage;
  modified: string;
}

export type RunEventType = 'step' | 'tool' | 'error';

/** One thing the agent of a run did. Its text is written by an agent: show it as text only. */
export interface RunEvent {
  seq: number;
  time: string;
  type: RunEventType;
  text: string;
}

export interface RunEventList {
  data: RunEvent[];
  /** Also once they are deleted. */
  has_events: boolean;
  kept_days: number;
}

// NOTE: people read "epic" and "task"; forge's API says `parent` and `parts`.
/** A task that a plan proposes, while the plan waits for approval. */
export interface ProposedPart {
  number: number;
  title: string;
  /** owner/name */
  repositories: string[];
  /** The numbers of other tasks of the same plan. */
  waits_for: number[];
  start_by_hand: boolean;
}

/** A task of an epic: a ticket of its own. */
export interface TicketPart extends ProposedPart {
  id: string;
  key: string;
  status: TicketStatus;
  station: Station;
  needs_person: boolean;
}

/** The epic a task belongs to. */
export interface TicketParent {
  id: string;
  key: string;
  title: string;
  status: TicketStatus;
  parts_total: number;
}

export interface PartsProgress {
  total: number;
  done: number;
  cancelled: number;
  running: number;
  needs_person: number;
  cost_usd: number;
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
  /**
   * The GitHub organization the ticket belongs to: its login in lower case. Set when the ticket
   * is created and never changed. Left out by a forge that works with one organization only.
   */
  organization?: string;
  repositories: string[];
  tags: string[];
  priority?: Priority;
  dod: string[];
  project_id?: string;
  /** Its own copy of the pipeline file it was created under; `config` is that file's sha256. */
  pipeline: { id: string; config: string; version: number };
  /** Who created the ticket. Nobody is assigned to one: agents do the work, people decide gates. */
  user_id: string;
  station: Station;
  /** Present only while the ticket waits at an open gate. */
  gate?: OpenGate;
  pull_requests?: PullRequest[];
  /** The ticket's place in its board column, lowest first. */
  rank: number;
  /** The sum of its runs' cost in US dollars; left out by a forge up to 1.3.0. */
  cost_usd?: number;
  auto_approve: boolean;
  // NOTE: an older forge leaves both out.
  waits_for?: LinkedTicket[];
  waited_for_by?: LinkedTicket[];
  // NOTE: an older forge leaves out all of these.
  /** On a task: its epic, its place there, and whether a person starts it. */
  parent?: TicketParent;
  part_number?: number;
  start_by_hand?: boolean;
  /** On an epic. */
  parts_paused?: boolean;
  parts_progress?: PartsProgress;
  /** Only while a plan that has tasks waits at its open gate. */
  proposed_parts?: ProposedPart[];
  /** ISO date-time */
  created: string;
  modified: string;
}

export type LinkedTicket = Pick<TicketSummary, 'id' | 'key' | 'title' | 'station' | 'status'>;

export interface Ticket extends TicketSummary {
  /** Every run, the oldest first. `station` is where the ticket is now. */
  runs: RunSummary[];
  /** Every gate it came to, the oldest first; left out by a forge up to 1.3.0. */
  gates?: Gate[];
  /** The artifacts the ticket's runs produced, its plans among them. */
  artifacts?: ArtifactSummary[];
  /** The tasks an epic was split into. */
  parts?: TicketPart[];
}

/** The body of POST /v1/tickets. */
export interface CreateTicket {
  title: string;
  description: string;
  type?: TicketType;
  origin: TicketSummary['origin'];
  risk?: Risk;
  /** One of GET /v1/organizations, by its login. Left out, forge gives the ticket its default one. */
  organization?: string;
  tags?: string[];
  priority?: Priority;
  dod: string[];
  /** `ready` saves it to the backlog; `in_progress` (forge's default) starts the pipeline. */
  status?: 'ready' | 'in_progress';
  waits_for?: string[];
  start_anyway?: boolean;
}

/** The body of PATCH /v1/tickets/{id}: at least one field. A refused change saves nothing. */
export interface UpdateTicket {
  title?: string;
  description?: string;
  type?: TicketType;
  /** Lowering the level needs a reason. */
  risk?: Risk;
  tags?: string[];
  priority?: Priority;
  dod?: string[];
  rank?: number;
  /** `in_progress` starts a backlog ticket, or a stopped one again; `cancelled` cancels a ticket. */
  status?: 'in_progress' | 'cancelled';
  // NOTE: it replaces the whole list, so an empty one clears it.
  waits_for?: string[];
  start_anyway?: boolean;
  parts_paused?: boolean;
}

/** A GitHub organization forge has a GitHub App for (GET /v1/organizations). */
export interface Organization {
  /** Lower case: what a ticket's `organization` holds. */
  login: string;
  /** The login as GitHub spells it. */
  name: string;
  /** The one a ticket gets when it names none. */
  default: boolean;
}

/** GET /v1/stats: the last 14 UTC days in numbers. */
export interface Stats {
  /** Every day, the oldest first; `day` is `YYYY-MM-DD`. */
  spend: { day: string; cost_usd: number }[];
  /** How many shipped tickets the times are averages of. */
  shipped: number;
  stations: { station: Station; agent_ms: number; person_ms: number }[];
}

/** The types whose content is text, which a person can write here. */
export const TEXT_ARTIFACT_TYPES = ['plan', 'design', 'data', 'link'] as const;
export type TextArtifactType = (typeof TEXT_ARTIFACT_TYPES)[number];
export const ARTIFACT_TYPES = [...TEXT_ARTIFACT_TYPES, 'image'] as const;
export type ArtifactType = (typeof ARTIFACT_TYPES)[number];

/** What an image shows. Two images of the same screen and size are a pair. */
export interface ArtifactImage {
  stage: 'before' | 'after';
  screen: string;
  size: 'desktop' | 'tablet' | 'mobile';
}

/** An artifact as lists and tickets show it: without its content, which can be large. */
export interface ArtifactSummary {
  id: string;
  type: ArtifactType;
  name: string;
  /** Only on an image. */
  image?: ArtifactImage;
  /** Who created it */
  user_id: string;
  created: string;
  modified: string;
}

/** A ticket that has an artifact, as the artifact shows it. */
export type ArtifactTicket = LinkedTicket;

/** GET /v1/artifacts: an artifact with the tickets that have it, in the order it was attached. */
export interface ListedArtifact extends ArtifactSummary {
  tickets: ArtifactTicket[];
}

/** GET /v1/artifacts/{id}: what a run made or uses, such as a plan's Markdown. */
export interface Artifact extends ArtifactSummary {
  /** The whole artifact; a link's content is its link, and an image's a base64 data URL. */
  content: string;
}

/** The body of POST /v1/artifacts, for what a person writes. Forge takes images too. */
export type CreateArtifact = Pick<Artifact, 'name' | 'content'> & { type: TextArtifactType };

/** The body of PATCH /v1/artifacts/{id}. Its type cannot change. */
export type UpdateArtifact = Partial<Pick<Artifact, 'name' | 'content'>>;

// ---- people ----

/** Least to most: each role can do what the one before it can, and more. */
export const ROLES = ['viewer', 'member', 'approver', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | 'mcp-servers:manage'
  | 'tickets:write'
  | 'tickets:delete'
  | 'gates:decide'
  | 'risks:ungate'
  | 'artifacts:write'
  | 'artifacts:delete'
  | 'models:manage'
  | 'users:manage';

/** `invited` until the first sign-in; `disabled` people were removed and cannot sign in. */
export type UserStatus = 'invited' | 'active' | 'disabled';

export interface User {
  id: string;
  email: string;
  /** As Google has it; left out until the first sign-in. */
  name?: string;
  /** What they want to be called; left out when they set none. */
  nickname?: string;
  role: Role;
  status: UserStatus;
  /** The email of who invited them; left out for the admins forge is deployed with. */
  invited_by?: string;
  created: string;
  modified: string;
  /** Their AI plans, which forge shows admins only; left out when they have none. */
  ai_credentials?: AiCredential[];
}

/** Who is signed in, and what their role lets them do besides reading. */
export interface Me extends Pick<User, 'id' | 'email' | 'name' | 'nickname' | 'role'> {
  permissions: Permission[];
}

/** The body of POST /v1/users. */
export type InviteUser = Pick<User, 'email' | 'role'>;

/** The body of PATCH /v1/users/me. An empty nickname takes it away. */
export type UpdateMe = Required<Pick<User, 'nickname'>>;

/** What a token may do at most; its owner's role limits it too. Only `approve` decides gates. */
export type TokenAccess = 'read' | 'write' | 'approve';

/** How long a token may work, in days. */
export const TOKEN_DAYS = [7, 30, 60, 90] as const;
export type TokenDays = (typeof TOKEN_DAYS)[number];

/** A personal token, or an app that signed in by itself, for a client that is not this UI. */
export interface Token {
  id: string;
  name: string;
  /** Who published the app. Left out on a personal token. */
  host?: string;
  access: TokenAccess;
  expires: string;
  /** To the minute. Left out when nothing has used it. */
  last_used?: string;
  created: string;
}

/** The body of POST /v1/users/me/tokens. */
export interface CreateToken extends Pick<Token, 'name' | 'access'> {
  expires_in_days: TokenDays;
}

/** The only answer that has the token itself. */
export interface CreatedToken extends Token {
  token: string;
}

export interface OauthClient {
  name: string;
  host: string;
  /** False when the person should be warned about it. */
  known: boolean;
  redirect_host: string;
}

/** What an AI client that signs in asks for, up to the person's role. */
export interface OauthInteraction {
  client: OauthClient;
  access: TokenAccess[];
}

/** The body of POST /v1/oauth/interactions/{uid}. */
export type AnswerInteraction = { decision: 'allow'; access: TokenAccess } | { decision: 'refuse' };

/** The AI providers whose plans can pay for runs. */
export type AiProvider = 'claude';

/** Why a plan did not pay: its provider refused the token, or the plan ran out for now. */
export type AiProblem = 'refused' | 'limit';

/** A person's own AI plan. Forge never shows its token again. */
export interface AiCredential {
  user_id: string;
  provider: AiProvider;
  problem?: AiProblem;
  /** When a run last had the problem. */
  last_failed?: string;
  /** When this token was saved. */
  created: string;
}

/** The body of PUT /v1/users/me/ai-credentials/{provider}. */
export interface SaveAiCredential {
  token: string;
}

/** The body of PATCH /v1/users/{id}: at least one field. */
export interface UpdateUser {
  role?: Role;
  status?: 'active' | 'disabled';
}

export interface Page<T> {
  metadata: { limit: number; page: number; total: number };
  data: T[];
}

/** How hard a model thinks, least to most. */
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** A model an agent can run on, and the efforts it supports: none when it takes no effort. */
export interface Model {
  id: string;
  efforts: Effort[];
}

/** GET /v1/models: the gateway's models, or its last good list while it does not answer. */
export interface ModelList {
  metadata: {
    source: 'gateway';
    available: boolean;
    /** When the list was read; left out when it never was. */
    fetched?: string;
    /** Why it cannot be read now. */
    error?: string;
  };
  data: Model[];
}

/** Whose value it is: the agent's own, or the pipeline's default. */
export type ValueSource = 'agent' | 'default';

/** The body of PUT /v1/pipeline/agents/{name}/settings: at least one field. `null` is the default. */
export interface SaveAgentSettings {
  model?: string | null;
  effort?: Effort | null;
}

/** An agent of the pipeline: `work` for a station's worker, and with `enabled` as a check or advisor. */
export interface PipelineAgent {
  name: string;
  /** The name a person sees. */
  title: string;
  description: string;
  /** The model its next run uses: its own, or the default; left out when neither is set. */
  model?: string;
  /** Left out by a forge up to 1.9.1, as are the effort and its source. */
  model_from?: ValueSource;
  /** Left out also when the model does not support the effort that is set. */
  effort?: Effort;
  effort_from?: ValueSource;
  system_prompt: string;
  skills: { name: string; description: string; content: string }[];
  /** On a check or an advisor: false when the station's `off` names it. */
  enabled?: boolean;
}

/** One loop: the worker, its checks (which can send the work back), and advisors (which can't). */
export interface PipelineStation {
  key: Exclude<Station, 'intake'>;
  max_rounds: number;
  work: PipelineAgent;
  checks?: PipelineAgent[];
  advisors?: PipelineAgent[];
  /** Where forge posts a merged ticket: on deploy only, left out while forge has no channel. */
  slack?: { channel: string };
}

/** `GET /v1/pipeline`: the file forge loaded at startup, with each agent's saved model and effort. */
export interface Pipeline {
  /** The sha256 of the pipeline file forge loaded. */
  config: string;
  stations: PipelineStation[];
  gates: { name: GateKind; title: string; after: PipelineStation['key'] }[];
}

export type McpAuthType = 'bearer' | 'header';

/** The stations an agent works at, so whose runs can get an MCP server. */
export const MCP_STATIONS = ['plan', 'build', 'review'] as const;
export type McpStation = (typeof MCP_STATIONS)[number];

/** A remote MCP server of the agents. Forge never answers with its token. */
export interface McpServer {
  id: string;
  name: string;
  url: string;
  auth_type: McpAuthType;
  auth_header?: string;
  enabled: boolean;
  all_organizations: boolean;
  organizations: string[];
  stations: McpStation[];
  token_set: boolean;
  /** False once forge's key changed: the token has to be saved again. */
  token_readable: boolean;
  token_saved: string;
  created: string;
  modified: string;
}

type McpServerSent = 'name' | 'url' | 'auth_type' | 'auth_header' | 'stations';
export type McpServerFields = Pick<McpServer, McpServerSent | 'all_organizations'> & {
  organizations?: string[];
};

/** The body of POST /v1/mcp-servers. */
export type CreateMcpServer = McpServerFields & { token: string };

/** The body of PATCH /v1/mcp-servers/{id}: a field left out keeps its value, the token too. */
export type UpdateMcpServer = Partial<CreateMcpServer & Pick<McpServer, 'enabled'>>;
