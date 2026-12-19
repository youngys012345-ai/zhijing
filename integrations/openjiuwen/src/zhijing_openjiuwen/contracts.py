from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Any


MAX_SYSTEM_PROMPT_CHARS = 32_000
MAX_USER_PROMPT_CHARS = 180_000
MAX_REQUEST_ID_CHARS = 160
REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._:/-]+$")
MODEL_PATTERN = re.compile(r"^[A-Za-z0-9._:/-]+$")


class ContractError(ValueError):
    """A safe validation error that may be returned to the caller."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True, slots=True)
class ExtractionRequest:
    request_id: str
    model: str
    system_prompt: str
    user_prompt: str


def _required_text(payload: dict[str, Any], key: str, max_chars: int) -> str:
    value = payload.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ContractError("INVALID_REQUEST", f"{key} must be a non-empty string")
    normalized = value.strip()
    if len(normalized) > max_chars:
        raise ContractError("REQUEST_TOO_LARGE", f"{key} exceeds {max_chars} characters")
    if "\x00" in normalized:
        raise ContractError("INVALID_REQUEST", f"{key} contains a null byte")
    return normalized


def parse_extraction_request(payload: Any, allowed_models: frozenset[str]) -> ExtractionRequest:
    if not isinstance(payload, dict):
        raise ContractError("INVALID_REQUEST", "request body must be a JSON object")
    request_id = _required_text(payload, "requestId", MAX_REQUEST_ID_CHARS)
    model = _required_text(payload, "model", 180)
    system_prompt = _required_text(payload, "systemPrompt", MAX_SYSTEM_PROMPT_CHARS)
    user_prompt = _required_text(payload, "userPrompt", MAX_USER_PROMPT_CHARS)
    if not REQUEST_ID_PATTERN.fullmatch(request_id):
        raise ContractError("INVALID_REQUEST", "requestId contains unsupported characters")
    if not MODEL_PATTERN.fullmatch(model):
        raise ContractError("INVALID_REQUEST", "model contains unsupported characters")
    if model not in allowed_models:
        raise ContractError("MODEL_NOT_ALLOWED", "requested model is not in OPENJIUWEN_ALLOWED_MODELS")
    return ExtractionRequest(request_id, model, system_prompt, user_prompt)

