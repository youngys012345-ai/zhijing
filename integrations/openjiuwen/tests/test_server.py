from __future__ import annotations

import asyncio
from contextlib import suppress
import unittest

from aiohttp.test_utils import TestClient, TestServer

from zhijing_openjiuwen.config import Settings
from zhijing_openjiuwen.server import WORKFLOW_KEY, create_app
from zhijing_openjiuwen.workflow import WorkflowResult


def settings(*, configured: bool) -> Settings:
    return Settings(
        host="127.0.0.1",
        port=8765,
        service_token="s" * 24 if configured else "",
        model_provider="openai",
        api_base="https://api.deepseek.com" if configured else "",
        api_key="test-key" if configured else "",
        default_model="deepseek-chat",
        allowed_models=frozenset({"deepseek-chat"}),
        verify_ssl=True,
    )


class FakeWorkflow:
    async def invoke(self, _request: object) -> WorkflowResult:
        return WorkflowResult(
            content='{"concepts":[],"relations":[],"corrections":[]}',
            duration_ms=12,
            workflow_id="test-workflow",
        )


class BlockingWorkflow:
    def __init__(self) -> None:
        self.started = asyncio.Event()
        self.cancelled = asyncio.Event()

    async def invoke(self, _request: object) -> WorkflowResult:
        self.started.set()
        try:
            await asyncio.Future()
        except asyncio.CancelledError:
            self.cancelled.set()
            raise


class SidecarServerTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        app = create_app(settings(configured=True))
        app[WORKFLOW_KEY] = FakeWorkflow()  # type: ignore[assignment]
        self.client = TestClient(TestServer(app))
        await self.client.start_server()

    async def asyncTearDown(self) -> None:
        await self.client.close()

    async def test_health_reports_the_installed_framework(self) -> None:
        response = await self.client.get("/health")
        payload = await response.json()
        self.assertEqual(response.status, 200)
        self.assertEqual(payload["framework"]["version"], "0.1.22")
        self.assertEqual(payload["status"], "ready")

    async def test_extraction_requires_the_service_token(self) -> None:
        response = await self.client.post("/v1/extractions", json={})
        self.assertEqual(response.status, 401)

    async def test_extraction_returns_a_sanitized_trace(self) -> None:
        response = await self.client.post(
            "/v1/extractions",
            headers={"Authorization": f"Bearer {'s' * 24}"},
            json={
                "requestId": "job-1/chunk-1",
                "model": "deepseek-chat",
                "systemPrompt": "Only JSON",
                "userPrompt": "source",
            },
        )
        payload = await response.json()
        self.assertEqual(response.status, 200)
        self.assertEqual(payload["trace"]["framework"], "openjiuwen")
        self.assertNotIn("systemPrompt", payload)
        self.assertNotIn("userPrompt", payload)

    async def test_client_disconnect_cancels_only_the_active_workflow(self) -> None:
        app = create_app(settings(configured=True))
        workflow = BlockingWorkflow()
        app[WORKFLOW_KEY] = workflow  # type: ignore[assignment]
        client = TestClient(TestServer(app, handler_cancellation=True))
        await client.start_server()
        self.addAsyncCleanup(client.close)

        request_task = asyncio.create_task(
            client.post(
                "/v1/extractions",
                headers={"Authorization": f"Bearer {'s' * 24}"},
                json={
                    "requestId": "job-cancel/chunk-1",
                    "model": "deepseek-chat",
                    "systemPrompt": "Only JSON",
                    "userPrompt": "source",
                },
            )
        )
        await asyncio.wait_for(workflow.started.wait(), timeout=2)
        request_task.cancel()
        with suppress(asyncio.CancelledError):
            await request_task

        await asyncio.wait_for(workflow.cancelled.wait(), timeout=2)


if __name__ == "__main__":
    unittest.main()
