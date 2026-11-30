import httpx
import asyncio
import pytest
from app import providers


def test_invalid_gemini_key_falls_back_to_groq(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "auto")
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    monkeypatch.setenv("GROQ_API_KEY", "test-groq-key")

    class Client:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            pass
        async def post(self, *args, **kwargs):
            return httpx.Response(401, request=httpx.Request("POST", "https://example.test"))

    async def groq(*args):
        return {"translation": "fallback", "fields": {}, "uncertain": [], "localized": {}}

    monkeypatch.setattr(providers.httpx, "AsyncClient", Client)
    monkeypatch.setattr(providers, "_groq", groq)
    result = asyncio.run(providers._live("hello", "worker", "hi", "kn", "Construction", []))
    assert result["translation"] == "fallback"


def test_gemini_only_does_not_fallback(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    monkeypatch.setenv("GROQ_API_KEY", "test-groq-key")

    class Client:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            pass
        async def post(self, *args, **kwargs):
            return httpx.Response(401, request=httpx.Request("POST", "https://example.test"))

    async def groq(*args):
        raise AssertionError("Groq must not run in Gemini-only mode")

    monkeypatch.setattr(providers.httpx, "AsyncClient", Client)
    monkeypatch.setattr(providers, "_groq", groq)
    with pytest.raises(Exception) as error:
        asyncio.run(providers._live("hello", "worker", "hi", "kn", "Construction", []))
    assert getattr(error.value, "status_code", None) == 503
