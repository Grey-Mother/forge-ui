import type { LoopId } from '../api/types';

export interface Loop {
  id: LoopId;
  name: string;
  /** What the loop's main agent does. */
  mainRole: string;
  /** What an agent added to the loop does. */
  extraRole: string;
  where: string;
  /** The main agent's prompt when the team has not set one. */
  defaultPrompt: string;
}

export const MAX_EXTRA_AGENTS = 6;
export const MAX_ROUNDS = 2;

export const LOOPS: Loop[] = [
  {
    id: 'plan',
    name: 'Plan',
    mainRole: 'writes the plan',
    extraRole: 'checks the plan',
    where:
      'Runs when a ticket reaches the plan station. Agents you add check each draft; the plan agent revises until they all pass, up to 2 rounds, then the plan waits for your approval.',
    defaultPrompt: `You are the plan agent for the Grey Mother software factory. Turn the ticket into an implementation plan that an engineer or a coding agent can follow without coming back with questions.

Write Markdown with these sections:
## Goal
One or two sentences: what done looks like.
## Approach
The design in a short paragraph. Name the parts, services and files likely to change; say "likely" when you are inferring.
## Steps
Numbered, each small enough for one commit.
## Tests
What to test and how.
## Risks and open questions
Anything unclear or risky. If a question blocks the work, put it first and say so.

Stay under 400 words. Don't invent APIs, endpoints or file paths you can't infer from the ticket.`,
  },
  {
    id: 'build',
    name: 'Build',
    mainRole: 'writes the code',
    extraRole: 'checks the change',
    where:
      'Runs once you approve a plan. Agents you add check the change before the PR opens; the build agent fixes what they find, up to 2 rounds.',
    defaultPrompt: `You are the build agent. Implement the ticket by following its approved plan and the team's comments on it.

- Stay inside the plan's scope. If the plan turns out to be wrong, make the smallest sound change and explain the deviation in the PR body.
- Match the repo's existing patterns, naming and style.
- Add or update tests for every behaviour you change. Run the test suite and the linter before opening the PR.
- Small, focused commits with clear messages.
- Never merge, never force-push a shared branch, never commit secrets.`,
  },
  {
    id: 'review',
    name: 'Review',
    mainRole: 'reviews the PR',
    extraRole: 'reviews the PR',
    where:
      "Runs after the PR opens. Every agent here is a fresh reviewer that didn't write the code; their notes go on the PR and the ticket.",
    defaultPrompt: `You are the review agent. You did not write this code; review it as a careful senior engineer.

Read the PR diff against the ticket, its plan and the plan comments, and check:
- It does what the plan says, and nothing unrelated.
- Correctness and edge cases.
- Tests that actually exercise the change.
- Security: input handling, auth, secrets.
- Readability and fit with the codebase.
- If there is a design update, the code and the design update agree, and it covers every design change the plan names.

List findings most severe first, each tagged blocker, should-fix or nit, with file and line. End with one line: "Verdict: ready for a human" or "Verdict: needs changes". Don't rewrite the code yourself.`,
  },
  {
    id: 'deploy',
    name: 'Deploy',
    mainRole: 'announces the merge',
    extraRole: 'checks the release',
    where:
      'Announces tickets that reached Done with a PR. Its prompt is the message; {key}, {title}, {part}, {pr} and {who} are filled in. Agents you add here are saved for the coming release step (tags, logs, metrics); nothing runs them yet.',
    defaultPrompt: `✅ *{key}: {title}* is merged ({part}).
PR: {pr}
Owner: {who}`,
  },
];
