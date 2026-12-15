# forge-ui

The web UI of Forge (Grey Mother), a software factory: tickets go in, agents plan, build and review them, and people approve the plan and merge the pull request.

The UI shows exactly what the [forge](https://github.com/Grey-Mother/forge) API serves, and stores nothing of its own.

- **Board**: Backlog, Plan, Build, Review and Done. A ticket's column comes from its station and status in forge. Dragging a ticket does only what forge can really do:
  - Backlog → Plan starts it (Build for an `R0` ticket).
  - Plan → Build approves its open `plan_approval` gate.
  - Review → Done approves its open `code_review` gate, which merges, so it asks first. After an approve the UI reads the ticket again: it says "moved" only when the ticket got there, and otherwise gives GitHub's merge error or says forge is still merging.
  - Inside a column it sets the ticket's `rank`, the order everyone sees.
  - Every other column is no drop target, and a hint says why when a drag starts. When forge refuses (a stale move is a `409`) the ticket goes back and a toast gives forge's reason.
  - By keyboard: Space picks a card up, the arrows move it, Space drops it. Or use "Move to…" in the ticket's `•••` menu.
  - The switch on the right (`V`) shows the same tickets as a pipeline: one row each, by station (`intake → plan → build → review → deploy`).
  - Show all, active, waiting for a person or your own tickets, filter by any number of owners, tags, priorities and risks (`F`), and search (`/`). Both views share the filter, and it is in the URL, so a link or Back keeps it. `N` opens a new ticket.
- **Tickets**: a filterable list, and a page per ticket with its description, done criteria, pull requests, repositories, risk and runs. Its `•••` menu edits it (lowering the risk needs a reason), moves it, cancels it behind a confirm, or deletes it. A done or cancelled ticket can only be reordered and deleted.
- **New ticket**: "Start now" submits to forge, which starts the real pipeline at once. "Save to backlog" keeps it at intake until someone moves it to Plan.
- **Artifacts**: references to plans, designs, data sets and links, from forge's `/v1/artifacts`. Filter by type, sort, add and delete. Designs are the artifacts of type `design`.
- **Agents**: forge serves nothing for these yet. The page names what forge has to add.
- **Settings**: who you are (`X-User-Id`), the theme, and forge's health.

## Quick start

Needs Node 26 (`.nvmrc`), pnpm 11 and Docker.

1. Start forge on `http://localhost:4500`: either its latest release with `pnpm devstack` here ([below](#devstack)), or your own clone as its README says.
2. Here:

```sh
pnpm install
pnpm import:board   # optional: fills forge with tickets to look at
pnpm dev            # http://localhost:5173
```

Then open Settings and say who you are. Without a name you can read, but not submit, move, edit, cancel or delete.

| Script                           | What it does                                    |
| -------------------------------- | ----------------------------------------------- |
| `pnpm dev`                       | Dev server on port 5173                         |
| `pnpm devstack`                  | A released forge, and optionally the UI's image |
| `pnpm import:board`              | Import a board export into forge's Postgres     |
| `pnpm build`                     | Type-check and build to `dist/`                 |
| `pnpm preview`                   | Serve the build locally                         |
| `pnpm type-check`                | `tsc`, no output                                |
| `pnpm lint` / `pnpm lint:fix`    | ESLint                                          |
| `pnpm prettier:check` / `:write` | Prettier                                        |
| `pnpm test` / `pnpm test:watch`  | Unit tests                                      |
| `pnpm integration-tests`         | Tests of the built image in front of forge      |

## How it talks to forge

The browser calls `/api` on its own origin, and a proxy passes that to forge, so forge needs no CORS. The dev server and the container both read where forge is from `FORGE_API_URL`.

| Where               | Setting         | Default                 |
| ------------------- | --------------- | ----------------------- |
| `pnpm dev` (`.env`) | `FORGE_API_URL` | `http://localhost:4500` |
| Container           | `FORGE_API_URL` | `http://forge:3000`     |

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

## Devstack

`pnpm devstack` runs a released forge with its own Postgres and Kafka in Docker, so the UI needs no clone of forge. It shares no port or name with forge's own devstack, except forge's 4500.

```sh
pnpm devstack                         # forge on http://localhost:4500, for `pnpm dev`

docker build -t forge-ui .
pnpm devstack --app-image forge-ui    # and the image on http://localhost:8090
pnpm integration-tests                # against that image

pnpm devstack down                    # stop it and delete its data
```

- `FORGE_VERSION` picks the forge release (its default is in `scripts/devstack.sh`; raise it when the UI starts to need a newer forge), `FORGE_PORT` and `UI_PORT` the ports.
- The UI container runs as a locked-down pod would: read-only root, no capabilities, not root.
- No agent runs and GitHub is fake, so a started ticket waits for a run that never reports, and an approved merge fails.
- `UI_URL=http://... pnpm integration-tests` tests a UI that runs somewhere else, such as a pod behind `kubectl port-forward`. It creates a ticket and deletes it.

## Running in Kubernetes

The image is nginx serving the static build. It sends `/api/` to `FORGE_API_URL` and every other unknown path to `index.html`. What a chart needs to know:

| What             | Value                                                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Image            | `ghcr.io/grey-mother/forge-ui/tags:<version>`, for amd64 and arm64                                                               |
| Port             | 8080                                                                                                                             |
| Setting          | `FORGE_API_URL`, forge's address with no slash at the end. Default `http://forge:3000`, forge's Service in the Grey-Mother chart |
| Probes           | `GET /health`, for liveness and readiness. It does not ask forge, so a forge outage does not restart the UI                      |
| User             | 101, not root                                                                                                                    |
| Read-only root   | Works with an `emptyDir` at `/tmp` and one at `/etc/nginx/conf.d`                                                                |
| forge's firewall | Forge's `networkPolicy.ui` must match the pod's labels, such as `app.kubernetes.io/name: forge-ui`                               |

- **Keep `/etc/nginx/conf.d` writable.** nginx's config is written there at startup. With a read-only root and no `emptyDir` there, the container exits with "can't create /etc/nginx/conf.d/default.conf".
- **Forge's name must resolve when nginx starts**, or the container exits and Kubernetes starts it again. After that nginx keeps the address, so point it at a Service, not at a pod.
- **Put a sign-in in front.** Forge trusts `X-User-Id`, and the UI passes on all of forge's API: whoever reaches the UI can act as anyone.

## CI and releases

The same workflows as forge's. Everything runs on GitHub's runners with the built-in token and pushes to the GitHub Container Registry.

| Workflow           | File            | Runs on              | What it does                                                                            |
| ------------------ | --------------- | -------------------- | --------------------------------------------------------------------------------------- |
| `🌱 deploy:branch` | `branches.yaml` | every branch push    | lint, unit tests, image for both platforms, integration tests of that image             |
| `📦 release:tag`   | `tags.yaml`     | manual run on `main` | picks the next version from the commits, tags it and retags the `main` image as release |
| `🗑️ delete:branch` | `cleanup.yaml`  | a branch is deleted  | removes that branch's image                                                             |

| Image   | Name                                                  |
| ------- | ----------------------------------------------------- |
| branch  | `ghcr.io/grey-mother/forge-ui/branches:<branch-slug>` |
| `main`  | `ghcr.io/grey-mother/forge-ui/main:main`              |
| release | `ghcr.io/grey-mother/forge-ui/tags:<version>`         |

The slug is the branch name plus a hash; `.github/scripts/slug.sh <branch>` prints it. A release needs a `feat:` or `fix:` commit since the last one, so PR titles follow [Conventional Commits](https://www.conventionalcommits.org). A release commits nothing to `main`: the git tag is the version, and the `version` in `package.json` is not updated.

In the repository's settings: turn on "Automatically delete head branches", and make the `forge-ui/tags` package public after the first release, or the cluster needs a pull secret.

## Stack

Vite, React 19, TypeScript (strict), React Router, TanStack Query, dnd-kit, Tailwind CSS 4, react-markdown. No UI kit.

## License

Apache-2.0. See [LICENSE](LICENSE).
