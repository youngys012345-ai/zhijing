# Open-source publication scope

This document defines the intended public boundary for Zhijing. It is a maintenance control, not a substitute for reviewing `git status` before every release.

## Ownership and license

- GitHub owner: [`youngys012345-ai`](https://github.com/youngys012345-ai).
- Planned repository: `youngys012345-ai/zhijing` (not created at the time of this update).
- Project license: MIT; see the repository-root `LICENSE` file.
- Third-party dependencies and adapted materials retain their original licenses and must remain listed in `THIRD_PARTY_NOTICES.md`.

## Public repository content

- Product source under `app/`, reusable database code under `db/`, and required worker code.
- Sanitized database migrations needed to run the public project.
- Deterministic tests, synthetic fixtures, and evaluation methods that do not expose user data.
- Runtime and evaluation scripts required by documented package commands.
- Product-facing assets whose redistribution rights are known.
- Technical documentation about conversation digestion, graph constraints, knowledge cards, provenance, retrieval, deployment, and security boundaries.
- Community health files under `.github/` and at the repository root.

## Private local content

The following content remains on the maintainer's machine and is ignored by Git:

- competition submissions, PPT source files, rendered decks, and upload packages;
- internal workboards, handoff logs, review scratchpads, and agent workspaces;
- raw user conversations, personal documents, private screenshots, and unsanitized evaluation data;
- local credentials, access codes, provider configuration, and deployment secrets;
- generated logs, browser traces, build caches, and temporary reports.

## Publication rules

1. Never use `git add .` without reviewing the complete staged diff.
2. Prefer `git add <explicit-path>` for the first public release.
3. Run a secret scan against both the working tree and Git history before creating the public remote.
4. Keep screenshots limited to synthetic or explicitly approved demo data.
5. State product limitations next to capability claims.
6. Publish benchmark numbers only with dataset version, metric definition, reproduction command, and limitations.
7. Review every new binary for origin, license, embedded metadata, and necessity.

## Initial release exclusions

The first public release intentionally excludes competition-specific deliverables, internal planning documents, generated review evidence, local agent skills, and one-off brand preparation scripts. These files are preserved locally and can be reconsidered individually later.
