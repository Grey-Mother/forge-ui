# forge-ui

The web UI of Forge (Grey Mother), a software factory: tickets go in, agents plan, build and review them, and people approve the plan and merge the pull request.

The UI shows exactly what the [forge](https://github.com/Grey-Mother/forge) API serves, and stores nothing of its own.

- **Board**: Backlog, Plan, Build, Review and Done. A ticket's column comes from its station and status in forge. Filter by owner, tag or text. Dragging a ticket does only what forge can really do:
  - Backlog → Plan starts it (Build for an `R0` ticket).
  - Plan → Build approves its open `plan_approval` gate.
  - Review → Done approves its open `code_review` gate, which merges, so it asks first. After an approve the UI reads the ticket again: it says "moved" only when the ticket got there, and otherwise gives GitHub's merge error or says forge is still merging.
  - Inside a column it sets the ticket's `rank`, the order everyone sees.
  - Every other column is no drop target, and a hint says why when a drag starts. When forge refuses (a stale move is a `409`) the ticket goes back and a toast gives forge's reason.
  - By keyboard: Space picks a card up, the arrows move it, Space drops it. Or use "Move to…" in the ticket's `•••` menu.
- **Pipeline**: the factory floor. Every ticket by station (`intake → plan → build → review → deploy`).
- **Tickets**: a filterable list, and a page per ticket with its description, done criteria, pull requests, repositories, risk and runs. Its `•••` menu edits it (lowering the risk needs a reason), moves it, cancels it behind a confirm, or deletes it. A done or cancelled ticket can only be reordered and deleted.
- **New ticket**: "Start now" submits to forge, which starts the real pipeline at once. "Save to backlog" keeps it at intake until someone moves it to Plan.
- **Artifacts**: references to plans, designs, data sets and links, from forge's `/v1/artifacts`. Filter by type, sort, add and delete. Designs are the artifacts of type `design`.
- **Agents**: forge serves nothing for these yet. The page names what forge has to add.
- **Settings**: who you are (`X-User-Id`), the theme, and forge's health.

## Quick start

Needs Node 26 (`.nvmrc`), pnpm 11 and Docker.

1. Start forge's devstack (Postgres and Kafka) and forge itself, as its README says. Forge listens on `http://localhost:4500`.
2. Here:

```sh
pnpm install
pnpm import:board   # optional: fills forge with tickets to look at
pnpm dev            # http://localhost:5173
```

Then open Settings and say who you are. Without a name you can read, but not submit, move, edit, cancel or delete.

| Script                           | What it does                                |
| -------------------------------- | ------------------------------------------- |
| `pnpm dev`                       | Dev server on port 5173                     |
| `pnpm import:board`              | Import a board export into forge's Postgres |
| `pnpm build`                     | Type-check and build to `dist/`             |
| `pnpm preview`                   | Serve the build locally                     |
| `pnpm type-check`                | `tsc`, no output                            |
| `pnpm lint` / `pnpm lint:fix`    | ESLint                                      |
| `pnpm prettier:check` / `:write` | Prettier                                    |
| `pnpm test` / `pnpm test:watch`  | Vitest                                      |

## How it talks to forge

The browser calls `/api` on its own origin, and a proxy passes that to forge, so forge needs no CORS. The dev server and the container both read where forge is from `FORGE_API_URL`.

| Where               | Setting         | Default                 |
| ------------------- | --------------- | ----------------------- |
| `pnpm dev` (`.env`) | `FORGE_API_URL` | `http://localhost:4500` |
| Container           | `FORGE_API_URL` | `http://forge:4500`     |

All requests go through `src/api/index.ts`. Each carries `X-Request-Id` (a new UUID) and `X-User-Id` (your name from Settings). The board and the ticket page ask forge again every 5 seconds, so a move by the orchestrator shows up without a reload.

## Importing a board

`pnpm import:board` writes tickets, runs and gates straight into forge's Postgres through `docker exec`, in one transaction. It is for a local forge only, newer than 1.2.0 (it writes the board order, `rank`), and forge must be running: each ticket gets a copy of forge's pipeline (`GET /v1/pipeline`), as a ticket made in forge does.

- It reads `src/seed/board.local.json` (an export of a Grey Mother board, **gitignored**) or, when that is missing, the invented `src/seed/demo.json`.
- The board's designs become artifacts of type `design`. A link forge already has is left as it is.
- Each ticket keeps its number, written as forge writes keys (`GM-12`, so a key forge already gave out fails the import), and its place: Backlog is `intake`/`ready`, Plan is `plan` with an open `plan_approval` gate, Build is `build` with a running run, Review is `review` with an open `code_review` gate, Done is `deploy`/`done`. Its `rank` is the board's own order, or newest first where the board has none. A review or done ticket with a pull request gets its `pull_requests` row, merged for a done one, so approving an imported review really merges.
- **Mind a forge with a real GitHub App key.** The imported pull requests are the board's real ones: approving an imported review ticket merges the real pull request, and cancelling one closes it. Import only into a forge whose GitHub key is fake, or don't approve or cancel imported review tickets.
- Run it again at any time: it first deletes what it imported before (`origin = 'import'` and a key it writes again, or that key zero-padded as the earlier script wrote it, `GM-007` for `GM-7`). Tickets created in forge are left alone, unless a client created one with `origin = 'import'` and one of those keys. A ticket dropped from the board since the last import stays in forge: delete it yourself. It never moves the key sequence back.
- `pnpm import:board --dry-run` prints the SQL instead.
- Env: `FORGE_PG_CONTAINER` (`postgres`), `FORGE_PG_USER` (`postgres`), `FORGE_PG_DB` (`forge`), `FORGE_API_URL` (`http://localhost:4500`, the forge on that database), `TICKET_KEY_PREFIX` (`GM`).

Imported runs have no agent behind them. Forge's run timeout treats them like any other: a run left `requested` or `running` is failed and retried, and the ticket ends up waiting for a person.

## What forge does not serve yet

The UI names these where they would appear, and shows no stand-in data.

| In the UI                   | Forge needs                                                         |
| --------------------------- | ------------------------------------------------------------------- |
| A "needs you" list          | A list of open gates (a gate is approved by moving its ticket)      |
| Plan text and review notes  | The run's `output`, `reason` and times on the station record        |
| Plan comments               | A `plan_comments` table and endpoints                               |
| Artifacts on a ticket       | A `ticket_artifacts` link and `artifacts` on the ticket (GM-020)    |
| Agent prompts               | A config table, `GET /v1/config`, `PUT /v1/config/agents/{station}` |
| Assigning a ticket          | `user_id` on `PATCH /v1/tickets/{id}`                               |
| Station tracks on the board | `stations` in the list (it comes only with a single ticket)         |
| People to pick from         | A users list; today `X-User-Id` is free text, with no sign-in       |

## Deploy

```sh
docker build -t forge-ui .
docker run -p 8080:8080 -e FORGE_API_URL=http://forge:4500 forge-ui
```

The image is nginx serving the static build. It sends `/api/` to `FORGE_API_URL` and every other unknown path to `index.html`. nginx resolves forge's host name when it starts, so forge's address must resolve at that point. Forge trusts `X-User-Id`, so put your own sign-in in front of this UI before exposing it.

## Stack

Vite, React 19, TypeScript (strict), React Router, TanStack Query, dnd-kit, Tailwind CSS 4, react-markdown. No UI kit.

## License

Apache-2.0. See [LICENSE](LICENSE).
