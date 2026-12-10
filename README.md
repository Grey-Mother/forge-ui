# forge-ui

The web UI of Forge (Grey Mother), a software factory: tickets go in, agents plan, build and review them, and people approve the plan and merge the pull request.

- **Board**: kanban of Backlog, Plan, Build, Review and Done. Drag tickets between columns and reorder them, filter by person, part or text.
- **Pipeline**: the factory floor. Every ticket by station (`intake → plan → build → review → deploy`), with the state of each station's latest run.
- **Tickets**: a sortable, filterable list, and a page per ticket with its run timeline, plan, review notes and artifacts.
- **Plan review**: read a plan as Markdown, comment on a line, edit it, approve it into Build.
- **Designs**, **Artifacts**, **Agents** (the prompt of each loop's agents) and **Settings**.

## Quick start

Needs Node 26 (`.nvmrc`) and pnpm 11.

```sh
pnpm install
pnpm dev        # http://localhost:5173
```

| Script                           | What it does                    |
| -------------------------------- | ------------------------------- |
| `pnpm dev`                       | Dev server on port 5173         |
| `pnpm build`                     | Type-check and build to `dist/` |
| `pnpm preview`                   | Serve the build locally         |
| `pnpm type-check`                | `tsc`, no output                |
| `pnpm lint` / `pnpm lint:fix`    | ESLint                          |
| `pnpm prettier:check` / `:write` | Prettier                        |
| `pnpm test` / `pnpm test:watch`  | Vitest                          |

## Data

All data access goes through one async module, `src/api/`. Today it is an in-memory store saved to the browser's `localStorage`; pages reach it only through the TanStack Query hooks in `src/api/queries.ts`. Moving to the Forge HTTP API means rewriting `src/api/index.ts` and nothing else. The types in `src/api/types.ts` follow the Forge API contract (`station`, `status`, `stations[]`, risk `R0`–`R3`), plus the fields the board needs.

Seed data:

- `src/seed/demo.json`: a small invented demo, committed. Used by builds and tests.
- `src/seed/board.local.json`: an optional snapshot of a real board, **gitignored**. The dev server uses it when the file exists. It is never bundled into a production build.

**Settings → Reset data** restores the seed.

## Configuration

| Where        | Setting              | Meaning                   |
| ------------ | -------------------- | ------------------------- |
| Container    | `FORGE_API_BASE_URL` | Base URL of the Forge API |
| Dev (`.env`) | `VITE_API_BASE_URL`  | The same, for `pnpm dev`  |

The built app reads its configuration at run time from `/config.js`, so one image serves every environment. The container writes that file from its environment when it starts.

## Deploy

```sh
docker build -t forge-ui .
docker run -p 8080:80 -e FORGE_API_BASE_URL=https://forge-api.example.com forge-ui
```

The image is nginx serving the static build, with every unknown path falling back to `index.html`. Without Docker, serve `dist/` from any static host with the same fallback, and edit `dist/config.js`.

## Stack

Vite, React 19, TypeScript (strict), React Router, TanStack Query, Tailwind CSS 4, dnd-kit, react-markdown. No UI kit.

## License

Apache-2.0. See [LICENSE](LICENSE).
