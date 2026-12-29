# forge-ui

The web UI of Forge: React, TypeScript, Tailwind 4 and Vite. [README.md](README.md) says what each page does and how to run it.

## Changing what people see

Read [DESIGN.md](DESIGN.md) first, and open the picture of the screen you change in [design/](design/). This holds for planning, building and reviewing.

- **Plan:** name the picture the change follows, and the existing parts it uses.
- **Build:** use the tokens and parts DESIGN.md lists, then go through its checklist.
- **Review:** compare the change with DESIGN.md and the picture. A break in the changed lines is a finding; name the rule. Old code that already differs is not.

## Before you push

```sh
pnpm lint
pnpm prettier:check
pnpm type-check
pnpm test
```

This repository is public: no real names, emails, tickets or tokens in code, tests or pictures.
