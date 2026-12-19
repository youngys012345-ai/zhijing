from __future__ import annotations

import asyncio
import hashlib
import importlib.metadata
import json

from zhijing_openjiuwen.config import load_settings
from zhijing_openjiuwen.contracts import ExtractionRequest
from zhijing_openjiuwen.workflow import KnowledgeExtractionWorkflow


SYSTEM_PROMPT = """你是知识抽取器。请根据来源返回一个 JSON 对象，不要返回 Markdown。
对象必须包含 concepts、relations、corrections 三个数组。concepts 中每一项包含 title、summary 和 evidence；evidence 中包含 quote，且 quote 必须逐字来自来源。"""

USER_PROMPT = """<SOURCE_CHUNK id="public-smoke-1">
user: 什么是检索增强生成？
assistant: 检索增强生成（RAG）会先从外部知识库检索相关证据，再让生成模型依据证据回答问题。
</SOURCE_CHUNK>"""


async def run() -> None:
    settings = load_settings()
    if not settings.configured:
        raise SystemExit("sidecar model configuration is incomplete")
    result = await KnowledgeExtractionWorkflow(settings).invoke(
        ExtractionRequest(
            request_id="public-smoke-1/chunk-1",
            model=settings.default_model,
            system_prompt=SYSTEM_PROMPT,
            user_prompt=USER_PROMPT,
        )
    )
    parsed = json.loads(result.content)
    if not isinstance(parsed, dict):
        raise RuntimeError("workflow output is not a JSON object")
    safe_summary = {
        "framework": "openjiuwen",
        "frameworkVersion": importlib.metadata.version("openjiuwen"),
        "workflowId": result.workflow_id,
        "durationMs": result.duration_ms,
        "outputSha256": hashlib.sha256(result.content.encode("utf-8")).hexdigest(),
        "topLevelKeys": sorted(parsed.keys()),
        "conceptCount": len(parsed.get("concepts", [])) if isinstance(parsed.get("concepts"), list) else None,
        "relationCount": len(parsed.get("relations", [])) if isinstance(parsed.get("relations"), list) else None,
        "correctionCount": len(parsed.get("corrections", [])) if isinstance(parsed.get("corrections"), list) else None,
    }
    print(json.dumps(safe_summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    asyncio.run(run())
