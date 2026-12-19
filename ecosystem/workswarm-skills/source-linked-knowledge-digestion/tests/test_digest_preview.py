from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


SKILL_ROOT = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_ROOT / "scripts" / "digest_preview.py"
EXAMPLE = SKILL_ROOT / "examples" / "input.json"


class PreviewHandler(BaseHTTPRequestHandler):
    received_path = ""
    received_payload: dict = {}
    received_cookie = ""

    def do_POST(self):  # noqa: N802 - stdlib callback name
        length = int(self.headers.get("content-length", "0"))
        type(self).received_path = self.path
        type(self).received_payload = json.loads(self.rfile.read(length))
        type(self).received_cookie = self.headers.get("cookie", "")
        body = json.dumps(
            {
                "jobId": "digest-skill-example-001",
                "status": "preview",
                "orchestration": {
                    "mode": "required",
                    "framework": "openjiuwen",
                    "runs": [
                        {
                            "frameworkVersion": "0.1.22",
                            "workflowId": "test-workflow",
                            "durationMs": 12,
                            "events": ["workflow_started", "workflow_completed"],
                        }
                    ],
                },
                "candidates": [
                    {
                        "id": "create-rag",
                        "operation": "create_node",
                        "evidence": [
                            {
                                "conversationId": "public-rag-conversation",
                                "messageId": "message-2",
                                "quote": "检索增强生成（RAG）会先从外部知识库检索相关证据",
                            }
                        ],
                    }
                ],
                "warnings": [],
            },
            ensure_ascii=False,
        ).encode("utf-8")
        self.send_response(200)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):  # noqa: A002
        return


class DigestPreviewClientTest(unittest.TestCase):
    def test_calls_application_preview_and_writes_validated_result(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), PreviewHandler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "preview.json"
            environment = os.environ.copy()
            environment["ZHIJING_DEMO_COOKIE"] = "zhijing_demo_session=test-session"
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPT),
                    "--base-url",
                    f"http://127.0.0.1:{server.server_port}",
                    "--input",
                    str(EXAMPLE),
                    "--output",
                    str(output),
                    "--timeout",
                    "5",
                ],
                check=False,
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=environment,
            )

            self.assertEqual(completed.returncode, 0, completed.stderr)
            summary = json.loads(completed.stdout)
            self.assertEqual(summary["framework"], "openjiuwen")
            self.assertEqual(summary["candidateCount"], 1)
            self.assertEqual(summary["evidenceCount"], 1)
            self.assertEqual(PreviewHandler.received_path, "/api/knowledge-digests/preview")
            self.assertEqual(PreviewHandler.received_payload["jobId"], "digest-skill-example-001")
            self.assertEqual(PreviewHandler.received_cookie, "zhijing_demo_session=test-session")
            self.assertEqual(json.loads(output.read_text(encoding="utf-8"))["status"], "preview")

    def test_rejects_direct_provider_result(self):
        result = {
            "status": "preview",
            "orchestration": {"mode": "optional", "framework": "direct", "runs": []},
            "candidates": [],
        }
        server = ThreadingHTTPServer(("127.0.0.1", 0), PreviewHandler)

        class DirectHandler(PreviewHandler):
            def do_POST(self):  # noqa: N802
                length = int(self.headers.get("content-length", "0"))
                self.rfile.read(length)
                body = json.dumps(result).encode("utf-8")
                self.send_response(200)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        server.server_close()
        server = ThreadingHTTPServer(("127.0.0.1", 0), DirectHandler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        with tempfile.TemporaryDirectory() as directory:
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPT),
                    "--base-url",
                    f"http://127.0.0.1:{server.server_port}",
                    "--input",
                    str(EXAMPLE),
                    "--output",
                    str(Path(directory) / "preview.json"),
                ],
                check=False,
                capture_output=True,
                text=True,
                encoding="utf-8",
            )

            self.assertEqual(completed.returncode, 1)
            self.assertIn("not orchestrated by openJiuwen", completed.stderr)


if __name__ == "__main__":
    unittest.main()
