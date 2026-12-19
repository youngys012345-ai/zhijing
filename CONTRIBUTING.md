# Contributing to Zhijing

Thanks for helping improve Zhijing. The project turns conversations and documents into source-linked knowledge graphs through an AI-propose, human-review workflow.

## Before you start

- Use GitHub Discussions for open-ended product ideas and usage questions once Discussions is enabled.
- Search existing issues before opening a new one.
- Open an issue before starting a large feature or architectural change.
- Never include API keys, private conversations, personal documents, or production data in an issue, fixture, screenshot, or pull request.

## Local development

Requirements:

- Node.js 22.13 or later
- pnpm matching the lockfile

```bash
pnpm install --frozen-lockfile
pnpm dev -- --port 3001
```

Copy `.env.demo.example` only when you need the guarded demo mode. Keep all real credentials in ignored local environment files.

## Quality checks

Run the smallest relevant checks while developing, then run the full required set before requesting review:

```bash
pnpm typecheck
pnpm lint
pnpm test:domain
pnpm test:qa
pnpm test:documents
pnpm build
```

UI changes should also run the relevant Playwright tests. Add deterministic DOM or computed-style assertions before screenshot assertions when possible.

## Pull requests

Keep each pull request focused. Use a Conventional Commits-style title:

```text
feat(digest): preserve source references on generated cards
fix(graph): prevent duplicate relation proposals
docs(readme): clarify local preview limitations
```

In the pull request description:

- explain the user problem and the chosen approach;
- list the checks you actually ran;
- include screenshots for visible UI changes;
- describe migrations, environment changes, and compatibility impact;
- disclose meaningful AI assistance and confirm that you reviewed and can explain the submitted code.

## Knowledge and evaluation data

Evaluation fixtures must be synthetic, licensed for redistribution, or explicitly approved for publication. Do not submit raw user conversations. Any benchmark claim must include the dataset version, metric definition, evaluation command, and known limitations.

## Security issues

Do not report vulnerabilities in a public issue. Follow [SECURITY.md](./SECURITY.md).
