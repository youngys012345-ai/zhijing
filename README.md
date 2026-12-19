<p align="center">
  <img src="./public/brand/zhijing-horizontal.png" alt="Zhijing" width="440" />
</p>

<h1 align="center">Zhijing</h1>

<p align="center">
  Turn AI conversations and documents into an evolving, source-linked knowledge graph.
  <br />
  AI proposes graph and knowledge-card updates. You review every change before it becomes knowledge.
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="https://www.jobwindmark.bond">Live demo</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="./docs/项目核心算法竞品分析.md">Algorithm analysis</a> ·
  <a href="./CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <img alt="Status: public preview" src="https://img.shields.io/badge/status-public_preview-2563eb" />
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-22c55e" />
  <img alt="Node.js 22.13 or later" src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?logo=nodedotjs&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white" />
  <img alt="Human in the loop" src="https://img.shields.io/badge/AI-human--in--the--loop-f59e0b" />
</p>

![Zhijing conversation and knowledge-graph workbench](./docs/assets/screenshots/workbench-conversations.png)

> [!IMPORTANT]
> Zhijing is a public-preview project for local evaluation and controlled demos. Browser-local accounts are not production authentication, and the current build is not a production multi-tenant service.
> The hosted demo uses a separate access code available from the maintainer or competition materials.

## Why Zhijing

Most AI chats disappear into a timeline. Traditional knowledge bases store finished documents but rarely explain how knowledge changed. Zhijing connects the two:

1. Talk with an AI or import a document.
2. Select the conversations or sources worth preserving.
3. Let the digestion pipeline propose graph, relation, and knowledge-card changes.
4. Review, edit, accept, or reject every proposal.
5. Commit approved changes with source provenance and an auditable rollback point.

The result is not another chat archive. It is a knowledge graph that grows through explicit, reviewable changes.

```mermaid
flowchart LR
    A[AI conversations and documents] --> B[Context-aware digestion]
    B --> C[Graph and card proposals]
    C --> D{Human review}
    D -->|Accept or edit| E[Versioned knowledge graph]
    D -->|Reject| F[No knowledge change]
    E --> G[Source-linked cards and grounded Q&A]
```

## Core capabilities

- **Conversation digestion** — split long conversations on semantic boundaries, retrieve only the relevant graph neighborhood, and generate bounded incremental proposals.
- **Human-controlled commits** — review additions, edits, relations, merges, and deletions before any knowledge change is applied.
- **Source-linked knowledge cards** — preserve exact conversation, document, page, paragraph, or image evidence behind accepted knowledge.
- **Editable knowledge graph** — create an initial map from a topic, then refine nodes, hierarchy, semantic relations, and cards over time.
- **Portable graph sharing** — generate a tamper-checked share code containing graph structure and cards, without private conversations or original files.
- **Grounded Q&A** — retrieve only from the selected knowledge library and return inspectable sources; a zero-hit query does not call a model.
- **Local recovery controls** — isolate libraries, validate backups, quarantine damaged data, undo edits, and roll back the latest digestion batch.

## Product views

| Review AI-proposed knowledge changes | Inspect the conversation sources behind a card |
| --- | --- |
| <img src="./docs/assets/screenshots/digest-review.png" alt="Reviewing an AI-proposed knowledge-card change" /> | <img src="./docs/assets/screenshots/knowledge-card-provenance.png" alt="Knowledge card with archived conversation sources" /> |

The screenshots use the project's real AI infrastructure learning example. Public fixtures and screenshots must remain synthetic or explicitly approved for publication.

## Quickstart

Requirements:

- Node.js 22.13 or later
- pnpm 11.24

```bash
git clone https://github.com/youngys012345-ai/zhijing.git
cd zhijing
corepack enable
pnpm install --frozen-lockfile
pnpm dev -- --port 3001
```

Open `http://localhost:3001`. The interface can store a user-provided model key locally, or you can configure a server-side provider for local development:

```bash
cp .env.example .dev.vars
```

```dotenv
DEEPSEEK_API_KEY=
DEEPSEEK_MODEL=deepseek-flash

DASHSCOPE_API_KEY=
BAILIAN_MODEL=qwen-plus
```

Never commit `.dev.vars`, exported browser settings, access codes, or real API keys.

## How the digestion pipeline works

Zhijing's main technical contribution is a constrained knowledge-change pipeline rather than a one-shot entity extractor:

1. **Context governance** estimates the selected model's budget, splits long sources on message or semantic boundaries, and keeps only bounded rolling context.
2. **Local graph retrieval** selects candidate nodes from titles, card semantics, and nearby graph structure instead of sending the entire graph to the model.
3. **Entity alignment** combines normalized labels, multilingual fuzzy matching, semantic evidence, and existing-card context to avoid duplicate concepts.
4. **Graph constraints** validate hierarchy direction, ontology domain and range, cycles, redundant edges, destructive changes, and confidence thresholds.
5. **Evidence binding** accepts only verifiable source spans and retains provenance across merged chunks and later card updates.
6. **Atomic review commits** use graph revisions, idempotency keys, audit snapshots, and batch rollback to keep retries and human edits safe.

Read the [algorithm upgrade report](./docs/knowledge-graph-algorithm-upgrade-2026-10.md), [long-context engineering notes](./docs/digest-context-engineering.md), and [competitive algorithm analysis](./docs/项目核心算法竞品分析.md) for details.

## Architecture

```text
React 19 workbench
├─ knowledge libraries, conversations, graph editor, review UI
├─ local snapshots, backup validation, and rollback
└─ Playwright functional and visual regression tests
                 │
                 ▼
Vinext API
├─ /api/chat                       streaming model chat
├─ /api/knowledge-digests/*        preview and idempotent commit
├─ /api/knowledge-qa               bounded grounded retrieval
├─ /api/documents/parse            PDF, DOCX, text, and local OCR
└─ /api/workbench/snapshot         authenticated snapshot contract
                 │
                 ├─ competition mode: authenticated openJiuwen sidecar
                 │  └─ WorkflowAgent → LLMComponent → sanitized trace
                 │
                 ▼
DeepSeek / Alibaba Cloud Model Studio / user-provided providers
```

The openJiuwen boundary is pinned to `openjiuwen==0.1.22` under [`integrations/openjiuwen`](./integrations/openjiuwen/). Its contract, health endpoint, authentication, WorkflowAgent construction, failure policy, and real-provider browser E2E have been verified with three sanitized demo conversations. The repository also includes a PostgreSQL schema and server-side snapshot contract, but the current frontend still relies primarily on browser-local state. Cross-device synchronization and production authentication remain roadmap work.

The reusable [`source-linked-knowledge-digestion`](./ecosystem/workswarm-skills/source-linked-knowledge-digestion/SKILL.md) Skill packages this review-only workflow for WorkSwarm. Its directory and release ZIP have both been imported successfully with official `workswarm==0.2.10`; Hub publication is intentionally not claimed until the public repository and publisher account are ready.

## Quality checks

```bash
pnpm typecheck
pnpm lint
pnpm test:domain
pnpm test:quality
pnpm test:qa
pnpm test:documents
pnpm test:sharing
pnpm test:openjiuwen
pnpm test:workswarm-skill
pnpm test:openjiuwen:real
pnpm test:e2e:openjiuwen:real
pnpm test:data
pnpm test:server-data
pnpm test:e2e
pnpm build
```

Real-provider tests may consume quota and run only when credentials are explicitly configured. Benchmark claims must identify the dataset version, metric definition, reproduction command, and limitations.

## Privacy and security boundaries

- API keys are excluded from backups and ignored by Git.
- Share codes include graph structure and knowledge cards, not conversations, source files, Q&A history, or digestion audit records.
- Imported files and conversations may contain sensitive information; do not use real user data in public fixtures or issue reports.
- Browser-local identity does not protect against malicious scripts or tampering on the same device.
- Public deployment requires real authentication, persistent rate limiting, durable storage ownership, transaction-safe commits, audit controls, and recovery exercises.

Read [SECURITY.md](./SECURITY.md) before reporting a vulnerability.

## Documentation

- [Project technical highlights](./docs/项目技术亮点.md)
- [Knowledge-graph algorithm upgrade](./docs/knowledge-graph-algorithm-upgrade-2026-10.md)
- [Long-conversation context engineering](./docs/digest-context-engineering.md)
- [Conversation digestion design](./docs/真实对话消化功能设计.md)
- [Algorithm competitive analysis](./docs/项目核心算法竞品分析.md)
- [Open-source publication scope](./docs/open-source-scope.md)
- [WorkSwarm source-linked digestion Skill](./ecosystem/workswarm-skills/source-linked-knowledge-digestion/SKILL.md)
- [Third-party notices](./THIRD_PARTY_NOTICES.md)

## Roadmap

- Complete production authentication and PostgreSQL-backed cross-device synchronization.
- Move original uploads to account-isolated object storage.
- Persist rate limits, digestion jobs, and audit events across multiple instances.
- Publish reproducible digestion-quality benchmarks with sanitized datasets.
- Publish the validated source-linked digestion Skill after the public repository and Hub publisher identity are ready.

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](./CONTRIBUTING.md), follow [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md), and never submit private conversations, personal documents, or credentials.

## License

Zhijing is released under the [MIT License](./LICENSE). Copyright © 2026 [youngys012345-ai](https://github.com/youngys012345-ai).

Third-party components remain under their respective licenses; see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
