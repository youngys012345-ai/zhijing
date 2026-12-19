from __future__ import annotations

import asyncio
from dataclasses import dataclass
import hashlib
import os
import secrets
import time
from typing import Any

from .config import Settings
from .contracts import ExtractionRequest


_sdk_logging_configured = False


def _new_session_id() -> str:
    """Create an isolated session so a failed run cannot poison its retry."""
    return f"zhijing-{secrets.token_hex(12)}"


def _configure_sdk_logging() -> None:
    """Disable openJiuwen payload logs before importing runtime components."""
    global _sdk_logging_configured
    if _sdk_logging_configured:
        return
    from openjiuwen.core.common.logging.log_config import configure_log_config

    level = os.getenv("OPENJIUWEN_SDK_LOG_LEVEL", "ERROR").strip().upper()
    if level not in {"WARNING", "ERROR", "CRITICAL"}:
        level = "ERROR"
    configure_log_config(
        {
            "backend": "default",
            "level": level,
            "output": ["console"],
            "interface_output": ["console"],
            "performance_output": ["console"],
            "structured_output_format": "json",
            "loggers": {
                "common": {"level": level},
                "interface": {"level": level},
                "prompt_builder": {"level": level},
                "performance": {"level": level},
            },
        }
    )
    _sdk_logging_configured = True


@dataclass(frozen=True, slots=True)
class WorkflowResult:
    content: str
    duration_ms: int
    workflow_id: str


class KnowledgeExtractionWorkflow:
    """Lazy openJiuwen WorkflowAgent cache keyed by the allowed model name."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._agents: dict[str, Any] = {}
        self._lock = asyncio.Lock()

    async def _agent_for(self, model: str) -> tuple[Any, str]:
        async with self._lock:
            cached = self._agents.get(model)
            if cached is not None:
                return cached

            _configure_sdk_logging()

            from openjiuwen.core.application.workflow_agent import WorkflowAgent
            from openjiuwen.core.foundation.llm import ModelClientConfig, ModelRequestConfig
            from openjiuwen.core.single_agent.legacy import WorkflowAgentConfig
            from openjiuwen.core.workflow import (
                End,
                LLMCompConfig,
                LLMComponent,
                Start,
                Workflow,
                WorkflowCard,
            )

            suffix = hashlib.sha256(model.encode("utf-8")).hexdigest()[:12]
            workflow_id = f"zhijing_source_linked_extraction_{suffix}"
            card = WorkflowCard(
                id=workflow_id,
                name="zhijing_source_linked_knowledge_extraction",
                version="1.0.0",
                description="Extract source-linked knowledge candidates for human review",
                input_params={
                    "type": "object",
                    "properties": {
                        "system_prompt": {"type": "string"},
                        "user_prompt": {"type": "string"},
                    },
                    "required": ["system_prompt", "user_prompt"],
                },
            )
            flow = Workflow(card=card)
            start = Start()
            llm = LLMComponent(
                LLMCompConfig(
                    model_client_config=ModelClientConfig(
                        client_provider=self._settings.model_provider,
                        api_key=self._settings.api_key,
                        api_base=self._settings.api_base,
                        verify_ssl=self._settings.verify_ssl,
                    ),
                    model_config=ModelRequestConfig(model=model),
                    template_content=[
                        {"role": "system", "content": "{{system_prompt}}"},
                        {"role": "user", "content": "{{user_prompt}}"},
                    ],
                    response_format={"type": "json"},
                    output_config={
                        "type": "object",
                        "description": "Knowledge extraction payload",
                        "properties": {"output": {"type": "string"}},
                        "required": ["output"],
                    },
                )
            )
            end = End({"responseTemplate": "{{output}}"})
            flow.set_start_comp(
                "start",
                start,
                inputs_schema={
                    "system_prompt": "${system_prompt}",
                    "user_prompt": "${user_prompt}",
                },
            )
            flow.add_workflow_comp(
                "extract",
                llm,
                inputs_schema={
                    "system_prompt": "${start.system_prompt}",
                    "user_prompt": "${start.user_prompt}",
                },
            )
            flow.set_end_comp("end", end, inputs_schema={"output": "${extract.output}"})
            flow.add_connection("start", "extract")
            flow.add_connection("extract", "end")
            agent = WorkflowAgent(
                WorkflowAgentConfig(
                    id=f"zhijing_digest_agent_{suffix}",
                    version="1.0.0",
                    description="Source-linked knowledge digestion agent",
                )
            )
            agent.add_workflows([flow])
            cached = (agent, workflow_id)
            self._agents[model] = cached
            return cached

    async def invoke(self, request: ExtractionRequest) -> WorkflowResult:
        from openjiuwen.core.runner.runner import Runner

        agent, workflow_id = await self._agent_for(request.model)
        started = time.perf_counter()
        session_id = _new_session_id()
        invoke_result = await Runner.run_agent(
            agent,
            {
                "system_prompt": request.system_prompt,
                "user_prompt": request.user_prompt,
            },
            session=session_id,
        )
        output_frame = invoke_result.get("output")
        result = getattr(output_frame, "result", output_frame)
        content = result.get("response") if isinstance(result, dict) else result
        if not isinstance(content, str) or not content.strip():
            raise RuntimeError("OPENJIUWEN_EMPTY_OUTPUT")
        return WorkflowResult(
            content=content.strip(),
            duration_ms=round((time.perf_counter() - started) * 1000),
            workflow_id=workflow_id,
        )

