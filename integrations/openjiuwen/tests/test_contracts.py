from __future__ import annotations

import unittest

from zhijing_openjiuwen.contracts import ContractError, parse_extraction_request
from zhijing_openjiuwen.workflow import _new_session_id


class ExtractionContractTests(unittest.TestCase):
    def test_each_workflow_invocation_gets_an_isolated_session(self) -> None:
        first = _new_session_id()
        second = _new_session_id()
        self.assertRegex(first, r"^zhijing-[0-9a-f]{24}$")
        self.assertNotEqual(first, second)

    def test_accepts_an_allowed_bounded_request(self) -> None:
        result = parse_extraction_request(
            {
                "requestId": "job-1/chunk-1",
                "model": "deepseek-chat",
                "systemPrompt": "Only JSON",
                "userPrompt": "<SOURCE_CHUNK>source</SOURCE_CHUNK>",
            },
            frozenset({"deepseek-chat"}),
        )
        self.assertEqual(result.request_id, "job-1/chunk-1")

    def test_rejects_models_outside_the_allowlist(self) -> None:
        with self.assertRaisesRegex(ContractError, "not in OPENJIUWEN_ALLOWED_MODELS"):
            parse_extraction_request(
                {
                    "requestId": "job-1",
                    "model": "unexpected-model",
                    "systemPrompt": "Only JSON",
                    "userPrompt": "source",
                },
                frozenset({"deepseek-chat"}),
            )

    def test_rejects_oversized_source_prompts(self) -> None:
        with self.assertRaises(ContractError) as context:
            parse_extraction_request(
                {
                    "requestId": "job-1",
                    "model": "deepseek-chat",
                    "systemPrompt": "Only JSON",
                    "userPrompt": "x" * 180_001,
                },
                frozenset({"deepseek-chat"}),
            )
        self.assertEqual(context.exception.code, "REQUEST_TOO_LARGE")


if __name__ == "__main__":
    unittest.main()
