# 知径 Release 与社区运营模板

## 1. Release 标题

```text
Zhijing v0.x.y — <one user-visible outcome>
```

示例：

```text
Zhijing v0.2.0 — Review conversations into shareable knowledge graphs
```

## 2. Release 正文模板

```markdown
## Highlights

一句话说明这个版本让用户新增了什么能力，不写“优化若干问题”。

![Release highlight](LINK_TO_REAL_SCREENSHOT)

### What's new

- **Feature name** — 用户现在可以完成什么；附文档或截图。
- **Feature name** — 用户现在可以完成什么；附文档或截图。

### Improvements

- 改进可观察行为和用户收益。

### Fixes

- 修复具体问题，并链接 PR / Issue。

## Upgrade guide

1. 备份数据。
2. 拉取新标签或镜像。
3. 更新依赖。
4. 执行迁移。
5. 启动并验证健康检查。

### Configuration changes

| Variable | Change | Required action |
|---|---|---|
| `EXAMPLE_VAR` | Added / changed / removed | What operators must do |

### Database migrations

- None，或明确写出迁移、备份和回滚步骤。

## Breaking changes

- None，或说明旧行为、新行为、迁移和回滚。

## Security

- 只描述已可公开的修复；未披露漏洞使用 Security Advisory 流程。

## Known limitations

- 明确写出当前仍不支持的场景。

## Verification

- Build: passed
- Unit / domain tests: x/x
- E2E: x/x
- Tested platforms: ...

## Contributors

感谢本版本贡献者和首次贡献者。

**Full changelog**: `v0.x-1...v0.x`
```

## 3. PR 标题规范

采用 Conventional Commits 风格：

```text
feat(digest): Add review filters for graph changes
fix(sharing): Reject incomplete knowledge graph codes
docs(readme): Add self-hosting quickstart
test(qa): Cover zero-hit retrieval behavior
```

允许类型：

| 类型 | 用途 | 进入用户 Changelog |
|---|---|---|
| `feat` | 新功能 | 是 |
| `fix` | Bug 修复 | 是 |
| `perf` | 可测量性能提升 | 是 |
| `docs` | 文档 | 否 |
| `test` | 测试 | 否 |
| `refactor` | 无行为变化重构 | 否 |
| `build` | 构建与依赖 | 视情况 |
| `ci` | CI | 否 |
| `chore` | 维护 | 否 |

## 4. PR 模板建议

```markdown
## Summary

What changed and what user or maintainer problem does it solve?

## Related issue

Closes #

## Change type

- [ ] Feature
- [ ] Bug fix
- [ ] Performance
- [ ] Refactor
- [ ] Documentation

## How to test

List exact commands and manual steps. Do not write only "tested locally".

## Visual evidence

Required for visible UI changes. Add before/after screenshots or a short recording.

## AI assistance

- [ ] No AI assistance
- [ ] AI-assisted
- [ ] Mostly AI-generated

I have reviewed the diff and can explain every submitted change.

## Checklist

- [ ] I reviewed my own diff.
- [ ] I added or updated tests for observable behavior.
- [ ] New and existing relevant tests pass.
- [ ] I updated documentation and migration notes where needed.
- [ ] I did not add secrets, private user data, or internal-only material.
- [ ] I documented breaking changes and rollback steps.
```

Mem0 的 PR 模板已经要求贡献者声明 AI 协助程度，并确认自己能够解释每一行变更。知径本身由 AI 协作开发，采用类似但更简洁的声明有助于减少“生成后未验证”的贡献。

## 5. Bug Issue Form 字段

必填：

- Problem summary
- Zhijing version / commit
- Installation method
- Operating system and browser
- Steps to reproduce
- Expected behavior
- Actual behavior
- Relevant logs（先脱敏）
- Screenshots or recording
- Minimal sample data
- Confirmation that no secret or personal data is included

不要让用户在公开 Issue 中提交 API Key、完整数据库、私人对话或安全漏洞细节。

## 6. Feature Request 字段

- User problem：谁在什么场景遇到什么问题？
- Desired outcome：希望完成什么，而不是指定内部实现。
- Current workaround
- Example workflow
- Alternatives considered
- Willingness to contribute

## 7. 标签体系

### 类型

`bug`、`enhancement`、`documentation`、`security`、`performance`、`refactor`

### 模块

`area: chat`、`area: digestion`、`area: graph`、`area: knowledge-card`、`area: qa`、`area: sharing`、`area: deployment`

### 状态

`needs reproduction`、`needs design`、`ready for implementation`、`blocked`、`stale`

### 社区

`good first issue`、`help wanted`、`first-time contributor`

标签总数保持克制；每个标签都应有使用规则，避免同义标签并存。

## 8. 社区响应规范

- Bug 首次回复先确认是否可复现，再讨论实现。
- 功能请求先回到用户问题和产品边界，不立即承诺排期。
- 安全问题引导到私密报告，不在公开 Issue 追问利用细节。
- AI 生成或辅助的 PR 与人工 PR 使用相同质量门槛。
- 不接受无法解释、没有运行测试、伪造日志或声称虚假指标的贡献。
- 对暂停维护或无计划支持的能力直接说明，不使用模糊承诺。

