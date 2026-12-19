from __future__ import annotations

import asyncio
import unittest
from unittest.mock import AsyncMock, patch

from openjiuwen.core.runner.runner import Runner

from zhijing_openjiuwen.config import Settings
from zhijing_openjiuwen.contracts import ExtractionRequest
from zhijing_openjiuwen.workflow import KnowledgeExtractionWorkflow


def settings() -> Settings:
    return Settings(
        host="127.0.0.1",
        port=8765,
        service_token="s" * 24,
        model_provider="openai",
        api_base="https://api.deepseek.com",
        api_key="test-key",
        default_model="deepseek-chat",
        allowed_models=frozenset({"deepseek-chat"}),
        verify_ssl=True,
    )


class WorkflowCancellationTests(unittest.IsolatedAsyncioTestCase):
    async def test_invoke_propagates_cancellation_into_runner(self) -> None:
        workflow = KnowledgeExtractionWorkflow(settings())
        workflow._agent_for = AsyncMock(  # type: ignore[method-assign]
            return_value=(object(), "test-workflow")
        )
        runner_started = asyncio.Event()
        runner_cancelled = asyncio.Event()

        async def blocking_run_agent(*_args, **_kwargs):
            runner_started.set()
            try:
                await asyncio.Future()
            except asyncio.CancelledError:
                runner_cancelled.set()
                raise

        request = ExtractionRequest(
            request_id="job-cancel/chunk-1",
            model="deepseek-chat",
            system_prompt="Only JSON",
            user_prompt="source",
        )
        with patch.object(Runner, "run_agent", new=blocking_run_agent):
            task = asyncio.create_task(workflow.invoke(request))
            await asyncio.wait_for(runner_started.wait(), timeout=2)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task

        self.assertTrue(runner_cancelled.is_set())


if __name__ == "__main__":
    unittest.main()
