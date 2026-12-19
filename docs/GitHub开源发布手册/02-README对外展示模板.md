# 知径 README 对外展示模板

> 用途：未来重写根目录 `README.md` 时复制并替换占位链接。  
> 默认策略：英文 README 为主，另建 `README.zh-CN.md` 完整翻译。  
> 不要在 Demo、文档和 License 未就绪前发布无效徽章或链接。

---

```markdown
<div align="center">
  <img src="./public/brand/zhijing-horizontal.png" alt="Zhijing" width="280" />

  <h1>Zhijing</h1>

  <p><strong>Turn AI conversations and documents into an evolving, source-linked knowledge graph.</strong></p>
  <p>AI proposes graph and knowledge-card updates. You review every change before it becomes knowledge.</p>

  <p>
    <a href="README.zh-CN.md">简体中文</a> ·
    <a href="https://REPLACE_WITH_DEMO_URL">Live Demo</a> ·
    <a href="./docs/getting-started/README.md">Documentation</a> ·
    <a href="./docs/ROADMAP.md">Roadmap</a>
  </p>

  <p>
    <a href="https://github.com/OWNER/REPO/actions"><img alt="Build" src="https://img.shields.io/github/actions/workflow/status/OWNER/REPO/ci.yml?branch=main" /></a>
    <a href="./LICENSE"><img alt="License" src="https://img.shields.io/github/license/OWNER/REPO" /></a>
    <a href="https://github.com/OWNER/REPO/releases"><img alt="Release" src="https://img.shields.io/github/v/release/OWNER/REPO?include_prereleases" /></a>
  </p>
</div>

![Zhijing knowledge digestion workflow](./docs/assets/screenshots/knowledge-digestion-overview.png)

> [!IMPORTANT]
> Zhijing is currently a public preview for local evaluation and product demos. It is not yet a production-ready multi-tenant service.

## Why Zhijing

Chat history is easy to create and hard to reuse. Traditional note-taking asks people to reorganize every useful idea by hand, while fully automatic memory systems can silently save wrong or duplicated knowledge.

Zhijing takes a review-first approach:

1. Talk with an AI or attach source documents.
2. Select the conversations you want to preserve.
3. Let AI propose new nodes, knowledge cards, and graph relations.
4. Review, edit, accept, or reject every proposed change.
5. Keep exploring the resulting graph, trace cards back to their sources, or share a clean graph copy.

## Core capabilities

- **Conversation-to-graph digestion** — convert selected conversations into structured, incremental graph updates.
- **Human-reviewed knowledge changes** — no graph mutation is applied until you approve it.
- **Source-linked knowledge cards** — keep summaries and learning points connected to supporting conversations and documents.
- **Editable knowledge graph** — reorganize hierarchy, add cross-links, and inspect each knowledge node.
- **Portable graph sharing** — export a self-contained share code and import it as an independent graph copy.
- **Grounded knowledge Q&A** — answer from the active library and show the retrieved sources.

## Quickstart

### Requirements

- Node.js 22.13 or later
- pnpm

```bash
git clone https://github.com/OWNER/REPO.git
cd REPO
pnpm install --frozen-lockfile
cp .env.demo.example .env.local
pnpm dev -- --port 3001
```

Open <http://localhost:3001>.

See the [configuration guide](./docs/getting-started/configuration.md) before enabling external model providers. Never commit API keys.

## How it works

```mermaid
flowchart LR
  A[Conversations and documents] --> B[Evidence-aware extraction]
  B --> C[Graph and card proposals]
  C --> D{Human review}
  D -->|Accept or edit| E[Versioned knowledge graph]
  D -->|Reject| F[No mutation]
  E --> G[Cards, sharing and grounded Q&A]
```

The digestion pipeline combines semantic chunking, local graph retrieval, entity alignment, relation constraints, evidence validation, and batch review. Read the [algorithm overview](./docs/algorithms/knowledge-digestion.md) for design choices and reproducible evaluation details.

## Architecture

```text
React workspace
├─ conversations and document context
├─ graph and knowledge-card editor
└─ review, sharing and grounded Q&A
            │
            ▼
Vinext API routes
├─ model streaming
├─ digestion preview and commit
├─ document parsing and OCR
└─ bounded knowledge retrieval
            │
            ▼
Configured model providers and account-scoped storage
```

See [Architecture](./docs/architecture/README.md) and [Self-hosting](./docs/self-hosting/README.md).

## Privacy and current limitations

- Local preview data is isolated by browser account namespace.
- API keys are excluded from workspace backups.
- Imported graph share codes include graph structure and cards, not private conversations or source files.
- Production authentication, cross-device sync, object storage, and multi-instance consistency are still in progress.

Read [Security](./SECURITY.md) before exposing an instance to the public internet.

## Documentation

- [Getting started](./docs/getting-started/README.md)
- [Architecture](./docs/architecture/README.md)
- [Knowledge digestion algorithm](./docs/algorithms/knowledge-digestion.md)
- [Self-hosting](./docs/self-hosting/README.md)
- [Evaluation and quality gates](./docs/quality/README.md)
- [Roadmap](./docs/ROADMAP.md)

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](./CONTRIBUTING.md), then look for issues labeled [`good first issue`](https://github.com/OWNER/REPO/labels/good%20first%20issue).

For security vulnerabilities, follow [SECURITY.md](./SECURITY.md) instead of opening a public issue.

## License

Licensed under the [Apache License 2.0](./LICENSE). Replace this sentence if the project owner selects another license.
```

---

## 中文一句话与功能名称对照

| English | 简体中文 |
|---|---|
| Turn AI conversations and documents into an evolving, source-linked knowledge graph. | 把 AI 对话与文档沉淀为可持续演进、可追溯来源的知识图谱。 |
| Conversation-to-graph digestion | 对话到知识图谱的知识消化 |
| Human-reviewed knowledge changes | 人工审核的知识变更 |
| Source-linked knowledge cards | 带来源的知识卡片 |
| Editable knowledge graph | 可编辑知识图谱 |
| Portable graph sharing | 可迁移的图谱分享 |
| Grounded knowledge Q&A | 基于来源的知识库问答 |

## README 自检

- 首屏是否在 10 秒内回答“它是什么、解决什么、如何试用”？
- 首图是否来自真实知径产品？
- Quickstart 是否在全新环境验证过？
- 是否诚实写明 Public Preview 和生产限制？
- 是否没有无效链接、占位徽章和未发布功能？
- 中英文 README 的功能、命令和限制是否一致？

