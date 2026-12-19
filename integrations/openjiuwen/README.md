# 知径 openJiuwen sidecar

该服务把 openJiuwen `WorkflowAgent` 放进“来源知识抽取”的真实调用链。知径主应用仍负责来源切块、局部图谱检索、证据校验、人工审核、幂等提交与回滚；sidecar 负责通过 openJiuwen 工作流执行模型抽取，并返回不含思维链的结构化运行轨迹。

## 本地启动

要求 Python 3.11–3.13。推荐 3.12。

```powershell
cd integrations/openjiuwen
python -m venv .venv
.\.venv\Scripts\python -m pip install -e .
Copy-Item .env.example .env.local
# 将 .env.local 中的配置注入当前进程后启动：
.\.venv\Scripts\python -m zhijing_openjiuwen.server
```

服务默认监听 `127.0.0.1:8765`。生产环境不要把端口直接暴露到公网；主应用与 sidecar 之间必须使用 `OPENJIUWEN_SERVICE_TOKEN`。

sidecar 会在导入运行时组件前把 openJiuwen SDK 日志限制为 `ERROR`，并关闭文件输出。不要在包含真实来源的环境把 `OPENJIUWEN_SDK_LOG_LEVEL` 调到 `INFO`：上游 SDK 的 INFO 事件可能包含工作流输入、模型响应或供应商 reasoning 元数据。

服务启用了 aiohttp 的请求 handler 取消传播。浏览器停止消化后，主应用会中止到 sidecar 的 fetch，连接断开再把 `CancelledError` 传入当前 `Runner.run_agent`。实现不会调用进程级 `Runner.stop()`，因此不会为了取消一个评委的请求而中断其他并发任务。

## HTTP 契约

- `GET /health`：返回依赖、配置和就绪状态，不回显密钥。
- `POST /v1/extractions`：执行真实 `WorkflowAgent` 工作流。

请求示例：

```json
{
  "requestId": "digest-job-1/chunk-1",
  "model": "deepseek-chat",
  "systemPrompt": "仅输出约定 JSON。",
  "userPrompt": "<SOURCE_CHUNK>...</SOURCE_CHUNK>"
}
```

响应中的 `trace.events` 仅包含工作流阶段、耗时和框架版本，不暴露模型思维链或来源全文。

## 真实链路冒烟

注入 sidecar 环境变量后运行：

```powershell
.\.venv\Scripts\python scripts\smoke_real.py
```

脚本只使用公开的合成 RAG 句子，并且只打印框架版本、工作流 ID、耗时、候选数量和输出哈希；不会打印密钥、提示词或模型原文。

