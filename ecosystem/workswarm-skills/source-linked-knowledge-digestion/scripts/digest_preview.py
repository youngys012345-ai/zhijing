#!/usr/bin/env python3
"""Call Zhijing's review-only knowledge digestion endpoint."""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any


class PreviewError(RuntimeError):
    """A safe, user-facing preview failure."""


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Create an openJiuwen-backed, source-linked Zhijing digest preview."
    )
    parser.add_argument(
        "--base-url",
        default=os.environ.get("ZHIJING_BASE_URL", "http://127.0.0.1:3001"),
        help="Zhijing application URL (default: %(default)s)",
    )
    parser.add_argument("--input", required=True, type=Path, help="Preview request JSON")
    parser.add_argument("--output", required=True, type=Path, help="Response JSON destination")
    parser.add_argument("--timeout", type=float, default=180.0, help="HTTP timeout in seconds")
    return parser.parse_args()


def load_request(path: Path) -> dict[str, Any]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise PreviewError(f"Cannot read valid input JSON: {error}") from error
    if not isinstance(payload, dict):
        raise PreviewError("Input JSON must be an object")
    conversations = payload.get("conversations")
    if not isinstance(conversations, list) or not conversations:
        raise PreviewError("Input must include at least one conversation")
    if not isinstance(payload.get("providerId"), str) or not payload["providerId"].strip():
        raise PreviewError("Input must include providerId")
    if not isinstance(payload.get("modelId"), str) or not payload["modelId"].strip():
        raise PreviewError("Input must include modelId")
    return payload


def endpoint(base_url: str) -> str:
    return base_url.rstrip("/") + "/api/knowledge-digests/preview"


def call_preview(base_url: str, payload: dict[str, Any], timeout: float) -> dict[str, Any]:
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    cookie = os.environ.get("ZHIJING_DEMO_COOKIE", "").strip()
    if cookie:
        headers["Cookie"] = cookie
    request = urllib.request.Request(
        endpoint(base_url),
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8")
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", errors="replace")
        try:
            failure = json.loads(body)
            code = failure.get("code", "HTTP_ERROR") if isinstance(failure, dict) else "HTTP_ERROR"
            message = failure.get("error", "Request failed") if isinstance(failure, dict) else "Request failed"
        except json.JSONDecodeError:
            code, message = "HTTP_ERROR", "Request failed"
        raise PreviewError(f"Zhijing returned HTTP {error.code} ({code}): {message}") from error
    except (urllib.error.URLError, TimeoutError) as error:
        raise PreviewError(f"Cannot reach Zhijing preview endpoint: {error}") from error
    try:
        result = json.loads(body)
    except json.JSONDecodeError as error:
        raise PreviewError("Zhijing returned invalid JSON") from error
    if not isinstance(result, dict):
        raise PreviewError("Zhijing returned a non-object response")
    return result


def validate_preview(result: dict[str, Any]) -> dict[str, Any]:
    if result.get("status") != "preview":
        raise PreviewError("Response is not a review-only preview")
    orchestration = result.get("orchestration")
    if not isinstance(orchestration, dict) or orchestration.get("framework") != "openjiuwen":
        raise PreviewError("Response was not orchestrated by openJiuwen")
    runs = orchestration.get("runs")
    if not isinstance(runs, list) or not runs:
        raise PreviewError("Response has no openJiuwen run trace")
    candidates = result.get("candidates")
    if not isinstance(candidates, list):
        raise PreviewError("Response candidates must be an array")
    evidence_count = 0
    for index, candidate in enumerate(candidates):
        if not isinstance(candidate, dict):
            raise PreviewError(f"Candidate {index + 1} is invalid")
        evidence = candidate.get("evidence")
        if not isinstance(evidence, list) or not evidence:
            raise PreviewError(f"Candidate {index + 1} has no exact source evidence")
        evidence_count += len(evidence)
    return {
        "status": "preview",
        "framework": "openjiuwen",
        "mode": orchestration.get("mode"),
        "runCount": len(runs),
        "frameworkVersions": sorted(
            {
                run.get("frameworkVersion")
                for run in runs
                if isinstance(run, dict) and isinstance(run.get("frameworkVersion"), str)
            }
        ),
        "candidateCount": len(candidates),
        "evidenceCount": evidence_count,
        "warningCount": len(result.get("warnings", []))
        if isinstance(result.get("warnings"), list)
        else 0,
    }


def write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    args = parse_args()
    try:
        request_payload = load_request(args.input)
        result = call_preview(args.base_url, request_payload, args.timeout)
        summary = validate_preview(result)
        write_json(args.output, result)
    except PreviewError as error:
        print(json.dumps({"status": "error", "error": str(error)}, ensure_ascii=False), file=sys.stderr)
        return 1
    print(json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
