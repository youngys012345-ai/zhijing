from __future__ import annotations

import importlib.metadata
import secrets
from typing import Any

from aiohttp import web

from . import __version__
from .config import Settings, load_settings
from .contracts import ContractError, parse_extraction_request
from .workflow import KnowledgeExtractionWorkflow


SETTINGS_KEY: web.AppKey[Settings] = web.AppKey("settings", Settings)
WORKFLOW_KEY: web.AppKey[KnowledgeExtractionWorkflow] = web.AppKey(
    "workflow", KnowledgeExtractionWorkflow
)


def _json(payload: dict[str, Any], status: int = 200) -> web.Response:
    return web.json_response(
        payload,
        status=status,
        headers={"Cache-Control": "no-store"},
    )


def _authorized(request: web.Request, settings: Settings) -> bool:
    header = request.headers.get("Authorization", "")
    expected = f"Bearer {settings.service_token}"
    return bool(settings.service_token) and secrets.compare_digest(header, expected)


async def health(request: web.Request) -> web.Response:
    settings = request.app[SETTINGS_KEY]
    try:
        framework_version = importlib.metadata.version("openjiuwen")
        framework_available = True
    except importlib.metadata.PackageNotFoundError:
        framework_version = None
        framework_available = False
    ready = settings.configured and framework_available
    return _json(
        {
            "status": "ready" if ready else "not_ready",
            "service": "zhijing-openjiuwen-sidecar",
            "version": __version__,
            "framework": {
                "name": "openjiuwen",
                "version": framework_version,
                "available": framework_available,
            },
            "configuration": {
                "configured": settings.configured,
                "defaultModel": settings.default_model,
                "allowedModels": sorted(settings.allowed_models),
            },
        },
        status=200 if ready else 503,
    )


async def extract(request: web.Request) -> web.Response:
    settings = request.app[SETTINGS_KEY]
    if not _authorized(request, settings):
        return _json({"error": "unauthorized", "code": "UNAUTHORIZED"}, 401)
    if not settings.configured:
        return _json(
            {"error": "openJiuwen sidecar is not configured", "code": "NOT_CONFIGURED"},
            503,
        )
    try:
        payload = await request.json(loads=__import__("json").loads)
        extraction = parse_extraction_request(payload, settings.allowed_models)
        result = await request.app[WORKFLOW_KEY].invoke(extraction)
    except ContractError as error:
        return _json({"error": error.message, "code": error.code}, 400)
    except (ValueError, TypeError):
        return _json({"error": "request body must be valid JSON", "code": "INVALID_JSON"}, 400)
    except Exception:
        return _json(
            {"error": "openJiuwen workflow execution failed", "code": "WORKFLOW_FAILED"},
            502,
        )
    return _json(
        {
            "requestId": extraction.request_id,
            "content": result.content,
            "trace": {
                "framework": "openjiuwen",
                "frameworkVersion": importlib.metadata.version("openjiuwen"),
                "workflowId": result.workflow_id,
                "durationMs": result.duration_ms,
                "events": ["workflow_started", "llm_extraction_completed", "workflow_completed"],
            },
        }
    )


def create_app(settings: Settings | None = None) -> web.Application:
    resolved = settings or load_settings()
    app = web.Application(client_max_size=256 * 1024)
    app[SETTINGS_KEY] = resolved
    app[WORKFLOW_KEY] = KnowledgeExtractionWorkflow(resolved)
    app.router.add_get("/health", health)
    app.router.add_post("/v1/extractions", extract)
    return app


def main() -> None:
    settings = load_settings()
    # Cancel only the active request handler when the upstream client disconnects.
    # This propagates asyncio.CancelledError into Runner.run_agent without calling
    # the process-global Runner.stop(), which would interrupt unrelated requests.
    web.run_app(
        create_app(settings),
        host=settings.host,
        port=settings.port,
        handler_cancellation=True,
    )


if __name__ == "__main__":
    main()

