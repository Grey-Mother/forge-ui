# Design rules

How forge-ui looks and talks. Read this before you change anything people see.

The source is the team's "Forge UI - Design System" canvas on claude.ai. This file and the pictures in [design/](design/) are its copy in the repository, for people and agents who cannot open the canvas. The names and tickets in the pictures are invented.

- **Changing a screen that has a picture:** open the picture first. The result should look like it belongs there.
- **Making a new screen:** start from the closest picture, and build it from the parts below.
- **The ticket asks for something else:** the ticket wins. Say so in the pull request.
- **The app differs from this file:** follow this file in the lines you change. Leave the rest of the screen alone, unless the ticket is about it. The known differences are [at the end](#where-the-app-still-differs).

| Picture                                                                | Shows                                                             |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [tickets](design/tickets.png), [tickets-dark](design/tickets-dark.png) | The board: header, filters, lanes, cards; the same in dark mode   |
| [ticket-runs](design/ticket-runs.png)                                  | A ticket's runs, and figures at the top of a page                 |
| [home](design/home.png)                                                | Figures and small charts                                          |
| [agents](design/agents.png)                                            | The loops, and an agent as a blob                                 |
| [artifacts](design/artifacts.png), [members](design/members.png)       | Lists: rows with hairlines, search and the main button at the top |
| [settings](design/settings.png)                                        | Forms, a segmented switch, key caps, a code block                 |
| [messages](design/messages.png)                                        | Toasts, errors, confirmations and empty states                    |
| [search](design/search.png), [search-states](design/search-states.png) | A window over the page: every state, dark mode and phone          |
| [sign-in](design/sign-in.png), [not-found](design/not-found.png)       | The two playful pages                                             |

The app differs from the ticket-runs picture on purpose: where a person asked for changes, the way back leaves from their gate, which stays on the line. It has no avatar on it.

## The idea

A white page, near-black words, hairlines and a lot of air. Colour is never decoration: it says who has to act.

- **Orange: a person.** Something waits for your decision.
- **Coral: an agent.** It is at work. An agent is drawn as a soft blob that breathes, never as a robot or a spinner.
- **Green: done.** **Red: failed**, or cannot be undone.
- Everything else is black, grey or white, the main button too.

## Colour

Use the tokens of `src/index.css`. Never write a colour in a component. Each token has a light and a dark value, so a new one needs both.

| For                                   | Use                                        | Light                               | Dark                  |
| ------------------------------------- | ------------------------------------------ | ----------------------------------- | --------------------- |
| Page                                  | `bg-bg`                                    | `#ffffff`                           | `#141416`             |
| Words                                 | `text-ink`                                 | `#0a0a0a`                           | `#ededee`             |
| Longer text                           | `text-(--tk-text)`                         | `#3f3f42`                           | `#c9c9ce`             |
| Second-rank words                     | `text-muted`                               | `#737373`                           | `#a3a3a8`             |
| Fields, hover, the chosen item        | `bg-panel2`                                | `#f4f4f4`                           | `#1f1f23`             |
| Hover on something already grey       | `bg-(--tk-hover)`                          | `#ececee`                           | `#2b2b30`             |
| Card or window                        | `bg-(--tk-card)`                           | `#ffffff`                           | `#1a1a1d`             |
| Lane behind cards                     | `bg-(--tk-lane)`                           | `#f7f7f8`                           | `#0e0e10`             |
| Hairline                              | `border-line`                              | black at 7%                         | white at 8%           |
| Dashed lines, outlines, idle marks    | `--tk-faint`                               | `#c9c9cf`                           | `#55555c`             |
| An agent: its blob / its words        | `bg-claude` / `text-(--tk-agent)`          | `#d97757` / `#b4532f`               | `#e08566` / `#eda088` |
| A person's turn: its mark / its words | `text-human` / `text-(--tk-ask)`           | `#e8590c` / `#c2460a`               | `#f28b45` / `#f5a268` |
| Behind a person's turn                | `bg-(--tk-ask-bg)`                         | orange at 6%                        | orange at 8%          |
| Done                                  | `text-ok`                                  | `#2f7d32`                           | `#6dbf73`             |
| Failed, or cannot be undone           | `text-bad`                                 | `#c62a2f`                           | `#f2555a`             |
| Plan / warning                        | `text-plan` / `text-warn`                  | `#0e7490` / `#b7791f`               | `#4fb6cc` / `#e3aa4a` |
| An epic: its key, bar and label       | `epicColor(key)`, `--epic-1` to `--epic-4` | four hues, mixed with `--color-ink` | the same, so lighter  |

- Coral and orange have a brighter value for marks and a darker one for words. Do not write words in the bright one: it is too pale to read. The same goes for `text-warn` in light mode: use it for marks.
- `--tk-faint` is for lines and marks, never for words that matter.
- The epic colours only tell epics apart, so they say nothing of who has to act. They come from the key's number and repeat after four; the key is always written beside them. A label's ground is 11% of its colour.
- Colour never stands alone. A word or an icon says the same.

## Type

Geist for everything. Geist Mono for ticket keys, code and small counts. Sentence case everywhere, never all capitals.

| For                                        | Size and weight                                                |
| ------------------------------------------ | -------------------------------------------------------------- |
| Page title                                 | `text-[26px] leading-[1.15] font-semibold tracking-[-0.025em]` |
| Title of a full-page moment (sign-in, 404) | 32px, the same weight                                          |
| Large figure, such as a cost               | 26px, semibold, with a caption below                           |
| Section title                              | 15px, semibold                                                 |
| Card or row title                          | `text-subtitle` (14px), `font-medium`                          |
| Text, buttons, fields                      | `text-body` (13px); a button is `font-medium`                  |
| Details under a title, dates, captions     | `text-[12.5px]` or `text-caption` (12px), `text-muted`         |
| Ticket keys, badges, initials, a run's log | `text-micro` (11px)                                            |

- Do not add another size. Make something stand out with weight or colour first.
- Write sizes as in the design. The build makes the whole UI 1.1 times bigger (`src/lib/scale.ts`), so a 13px text measures 14.3px in the browser. That is not a mistake to fix. A size in a `style` or an SVG goes through `rem()`.

## Space and shape

- Gaps are mostly 6, 8, 10 and 12px inside a part, and 24px or more between parts. When unsure, leave more air and draw fewer boxes.
- Lists are rows with a hairline between them, not a stack of cards. Cards are for things that move or open, such as tickets.
- Corners: 6px for small buttons and row hovers, 7px for buttons and fields, 8px for cards, 10px for toasts and panels, 14px for the search window. Round only for people, agents and marks.
- Depth is a hairline ring and a faint shadow (`--tk-ring`, `--tk-shadow`). Only what floats over the page gets `--tk-lift`.
- A run's log and its raw result are black with the dark tokens, in the light theme too.
- One dashed line means a cut or a path. Do not use it as a plain border.

## Parts

Look here before you make a new one. Icons and shared parts are in `src/components/ui.tsx`; the classes are in `src/index.css`.

| Part            | Use                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| Main button     | `tk-btn tk-pri`: black, 34px high. One per view, or per question                                     |
| Other button    | `tk-btn`: plain words, grey on hover. `tk-line` adds an outline when it would not look like a button |
| Icon button     | `tk-icon`, with an `aria-label`                                                                      |
| Field           | `tk-field`; a search field is grey with its shortcut at the end                                      |
| Card            | `tk-card`                                                                                            |
| Row             | `tk-row`                                                                                             |
| Menu or popover | `tk-pop`                                                                                             |
| Shortcut        | `tk-kbd`                                                                                             |
| Agent at work   | `tk-blob` with `tk-shim` words: "Building…"                                                          |
| Person          | `<Avatar initials>`: two letters on a pale colour of their own                                       |
| Icon            | `<Icon>`: 16px grid, 1.6 line, round ends. Draw a missing one the same way; add no icon library      |
| Choice of a few | A segmented switch: grey track, the chosen one white                                                 |

The older `btn` classes are for screens that already use them. In one screen, do not mix the two.

## The office

- `/office` is the one page with a picture in it. The rules above hold for all that lies over the picture: labels, bars and panels.
- The colours keep their meaning there: an orange folder waits for you, everything else in an agent's hands is blue. Rooms and clothes have colours of their own, as they only say which department: everyone in one wears the same.
- Nobody is made up: no person works or walks unless forge says so. Who has no ticket is shown as free. Four things are only for show: the slap (who gets one sulks and types faster for a while, and the panel says that the real agent does not), how people react to you (they look up, wave, flinch after a slap, and stare back when you read along behind them), the coffee, and the party when a full pallet of eight ships, where people cheer, the truck drives off and the one at the dock sweeps up the confetti. The crates are real tickets, so a party stands for eight that shipped, and there is never more than one in 45 seconds.
- Trouble shows from afar, and only when it is real: the test machine smokes and flashes red while checks have failed, and a ticket that takes more than twice as long as usual puts a red folder on its department's pile and its agent on their feet (`trouble.ts`).
- The papers on your desk are real gates, and they are decided in the ticket's own panel, with the same words and the same second question before a merge. The stamp comes only after forge took the decision. It is a picture of a rubber stamp, so it alone may be in capitals.
- While the models load, the page says so in words: a scene has no grey shape to stand in for it.
- A replay shows only what forge recorded. Nothing can be decided in it, and it says what time it shows.
- Sound never tells anything that the picture does not. It starts after the first click or key, and `M` mutes it for good.
- By day and by night is the theme. With reduced motion people do not walk, and nothing moves by itself.

## Messages

See [the picture](design/messages.png). Pick by what happened, not by how important it feels.

| When                       | Show                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| The person did something   | A toast (`toast()`). Good news leaves by itself; an error stays, with "Try again"                     |
| One ticket is stuck        | A line on that ticket: why, and the one thing to do. It stays until it is fixed                       |
| Forge itself has a problem | One black bar, the same on every page, one at a time                                                  |
| It cannot be undone        | A question right where they clicked, not in a new window. If it can be undone, do it and offer "Undo" |
| There is nothing to show   | One line that says so, and one way on                                                                 |
| It is loading              | Grey shapes of what is coming, in its place. No spinner                                               |

## Words

- Short, plain and friendly. Say what happened, then what to do: "Paused at its $10 limit", "Add $5".
- A button says what it does: "Approve and merge", "Yes, reject", "Keep it". Never "OK", "Submit" or "Confirm".
- An error says what did not happen, not whose fault it is: "Your comment wasn't sent."
- A joke is fine where nothing is at stake: an empty list, the 404 page. Never in an error, a cost or a question that cannot be undone.

## Motion

- 80 to 240ms for small things, up to 500ms for a panel that makes room for itself. `--ease-out-soft` for what comes in.
- Hover changes colour only; nothing jumps.
- Movement shows where something went: a card glides to its new lane, a panel makes room for itself.
- Only an agent at work moves without being touched.
- Everything still works with reduced motion. `src/index.css` turns animations off; one drawn in JavaScript must check it itself.

## Before you open the pull request

- [ ] It looks right in light and dark mode.
- [ ] It looks right at 1440px and at 390px wide. Below 700px the rail is a bar at the bottom, and the board shows one column.
- [ ] It works by keyboard, the focus ring shows, and buttons with only an icon have a name.
- [ ] Empty, loading, failed and very long content are handled.
- [ ] No colour is written in a component, and no text size is outside the table above. `pnpm lint` checks both.

## Where the app still differs

Known on 2026-12-29. Do not copy these into new work, and remove a line here when it is fixed.

- **Page titles.** Tickets, Artifacts, Agents and a ticket's page use `text-display font-bold` (28px, 700). The design has 26px semibold, as Settings, Members and MCP servers do.
- **Text sizes and colours.** `eslint-suppressions.json` counts, per file, the ones from before `pnpm lint` checked them.
- **Buttons.** The dialogs, the ticket page, Artifacts and parts of Settings use the older `btn`: 36px high, 8px corners and a shadow. The design's button is flat, as `tk-btn`.
- **Weights.** `font-semibold` is 550 in the app and 600 in the design.
- **Red.** The app has one red. The design's messages use a brighter one for marks (`#e5484d`) and a darker one for words (`#c4302b`).

- **Confirmations.** A ticket's own page asks in a dialog before a merge and at a gate. The design asks in place, as the ticket beside the board does.
- **The black bar.** Only Tickets has one, for forge not answering.
- **Loading.** Some pages still show the word "loading…" instead of grey shapes.

## Updating this file

When the canvas changes, change this file and the picture in the same pull request. Take pictures at 1280 × 760, with invented names and tickets only: this repository is public.
