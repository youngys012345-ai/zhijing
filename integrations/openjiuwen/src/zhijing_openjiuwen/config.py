from __future__ import annotations

from dataclasses import dataclass
import os


@dataclass(frozen=True, slots=True)
class Settings:
    host: str
    port: int
    service_token: str
    model_provider: str
    api_base: str
    api_key: str
    default_model: str
    allowed_models: frozenset[str]
    verify_ssl: bool

    @property
    def configured(self) -> bool:
        return bool(
            len(self.service_token) >= 24
            and self.api_key
            and self.api_base
            and self.model_provider
            and self.default_model in self.allowed_models
        )


def _port(value: str | None) -> int:
    try:
        port = int(value or "8765")
    except ValueError as error:
        raise RuntimeError("OPENJIUWEN_PORT must be an integer") from error
    if port < 1 or port > 65_535:
        raise RuntimeError("OPENJIUWEN_PORT must be between 1 and 65535")
    return port


def load_settings() -> Settings:
    default_model = os.getenv("OPENJIUWEN_MODEL", "deepseek-chat").strip()
    allowed_models = frozenset(
        model.strip()
        for model in os.getenv("OPENJIUWEN_ALLOWED_MODELS", default_model).split(",")
        if model.strip()
    )
    return Settings(
        host=os.getenv("OPENJIUWEN_HOST", "127.0.0.1").strip(),
        port=_port(os.getenv("OPENJIUWEN_PORT")),
        service_token=os.getenv("OPENJIUWEN_SERVICE_TOKEN", "").strip(),
        model_provider=os.getenv("OPENJIUWEN_MODEL_PROVIDER", "openai").strip(),
        api_base=os.getenv("OPENJIUWEN_API_BASE", "").strip().rstrip("/"),
        api_key=os.getenv("OPENJIUWEN_API_KEY", "").strip(),
        default_model=default_model,
        allowed_models=allowed_models,
        verify_ssl=os.getenv("OPENJIUWEN_LLM_SSL_VERIFY", "true").strip().lower() == "true",
    )

