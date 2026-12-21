"""Modular LLM provider layer.

Every provider exposes `stream(system, messages, tools, max_tokens)` — a generator that yields
("text", delta) events and finally ("final", LLMResponse). Messages and responses use
provider-neutral content blocks (see models.Message).
"""
import json
import logging
from dataclasses import dataclass, field

import requests
from django.conf import settings

log = logging.getLogger(__name__)


class ProviderNotConfigured(Exception):
    pass


class ProviderError(Exception):
    pass


@dataclass
class LLMResponse:
    blocks: list = field(default_factory=list)
    stop_reason: str = "end_turn"  # end_turn | tool_use | max_tokens
    tokens_in: int = 0
    tokens_out: int = 0

    @property
    def text(self):
        return "".join(b["text"] for b in self.blocks if b["type"] == "text")

    @property
    def tool_uses(self):
        return [b for b in self.blocks if b["type"] == "tool_use"]


class AnthropicProvider:
    name = "anthropic"

    def __init__(self):
        if not settings.ANTHROPIC_API_KEY:
            raise ProviderNotConfigured("ANTHROPIC_API_KEY is not set in backend/.env")
        import anthropic
        self.client = anthropic.Anthropic(api_key=settings.ANTHROPIC_API_KEY)
        self.model = settings.ANTHROPIC_MODEL

    def stream(self, system, messages, tools, max_tokens=4096):
        import anthropic
        # Drop provider-specific extras (e.g. Gemini thought signatures) that Anthropic would reject.
        messages = [{**m, "content": [{k: v for k, v in b.items() if k != "extra"} for b in m["content"]] if isinstance(m["content"], list) else m["content"]} for m in messages]
        kwargs = dict(model=self.model, max_tokens=max_tokens, system=system, messages=messages)
        if tools:
            kwargs["tools"] = [{"name": t["name"], "description": t["description"], "input_schema": t["parameters"]} for t in tools]
        try:
            with self.client.messages.stream(**kwargs) as stream:
                for event in stream:
                    if event.type == "content_block_delta" and getattr(event.delta, "type", "") == "text_delta":
                        yield ("text", event.delta.text)
                final = stream.get_final_message()
        except anthropic.APIStatusError as e:
            raise ProviderError(f"Anthropic API error {e.status_code}: {getattr(e, 'message', e)}") from e
        except anthropic.APIConnectionError as e:
            raise ProviderError(f"Could not reach Anthropic API: {e}") from e
        blocks = []
        for b in final.content:
            if b.type == "text":
                blocks.append({"type": "text", "text": b.text})
            elif b.type == "tool_use":
                blocks.append({"type": "tool_use", "id": b.id, "name": b.name, "input": b.input})
        yield ("final", LLMResponse(blocks=blocks, stop_reason="tool_use" if final.stop_reason == "tool_use" else final.stop_reason,
                                    tokens_in=final.usage.input_tokens, tokens_out=final.usage.output_tokens))


class OpenAIProvider:
    """OpenAI-compatible Chat Completions (also works with compatible gateways via OPENAI_BASE_URL)."""
    name = "openai"

    def __init__(self):
        import os
        if not settings.OPENAI_API_KEY:
            raise ProviderNotConfigured("OPENAI_API_KEY is not set in backend/.env")
        self.model = settings.OPENAI_MODEL
        self.base = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")

    def _convert(self, system, messages):
        out = [{"role": "system", "content": system}]
        for msg in messages:
            content = msg["content"] if isinstance(msg["content"], list) else [{"type": "text", "text": msg["content"]}]
            if msg["role"] == "assistant":
                text = "".join(b.get("text", "") for b in content if b["type"] == "text")
                calls = []
                for b in content:
                    if b["type"] == "tool_use":
                        call = {"id": b["id"], "type": "function", "function": {"name": b["name"], "arguments": json.dumps(b["input"])}}
                        if b.get("extra"):  # e.g. Gemini's thought_signature must be sent back unchanged
                            call["extra_content"] = b["extra"]
                        elif "googleapis.com" in getattr(self, "base", ""):
                            # Older turns saved without a signature: Gemini's documented placeholder skips the check.
                            call["extra_content"] = {"google": {"thought_signature": "skip_thought_signature_validator"}}
                        calls.append(call)
                m = {"role": "assistant", "content": text or None}
                if calls:
                    m["tool_calls"] = calls
                out.append(m)
            else:
                texts = []
                for b in content:
                    if b["type"] == "tool_result":
                        out.append({"role": "tool", "tool_call_id": b["tool_use_id"], "content": b["content"] if isinstance(b["content"], str) else json.dumps(b["content"])})
                    elif b["type"] == "text":
                        texts.append(b["text"])
                if texts:
                    out.append({"role": "user", "content": "\n".join(texts)})
        return out

    def stream(self, system, messages, tools, max_tokens=4096):
        body = {"model": self.model, "messages": self._convert(system, messages), "max_tokens": max_tokens}
        if tools:
            body["tools"] = [{"type": "function", "function": {"name": t["name"], "description": t["description"], "parameters": t["parameters"]}} for t in tools]
        try:
            r = requests.post(f"{self.base}/chat/completions", json=body, timeout=120,
                              headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"})
        except requests.RequestException as e:
            raise ProviderError(f"Could not reach OpenAI API: {e}") from e
        if r.status_code >= 400:
            raise ProviderError(f"OpenAI API error {r.status_code}: {r.text[:300]}")
        data = r.json()
        choice = data["choices"][0]
        msg = choice["message"]
        blocks = []
        if msg.get("content"):
            blocks.append({"type": "text", "text": msg["content"]})
            yield ("text", msg["content"])
        for c in msg.get("tool_calls") or []:
            try:
                args = json.loads(c["function"]["arguments"] or "{}")
            except json.JSONDecodeError:
                args = {}
            block = {"type": "tool_use", "id": c.get("id") or f"call_{len(blocks)}", "name": c["function"]["name"], "input": args}
            if c.get("extra_content"):
                block["extra"] = c["extra_content"]
            blocks.append(block)
        usage = data.get("usage", {})
        yield ("final", LLMResponse(blocks=blocks, stop_reason="tool_use" if msg.get("tool_calls") else "end_turn",
                                    tokens_in=usage.get("prompt_tokens", 0), tokens_out=usage.get("completion_tokens", 0)))


PROVIDERS = {"anthropic": AnthropicProvider, "openai": OpenAIProvider}

# Tests can install a scripted provider here.
_override = None


def set_provider_override(factory):
    global _override
    _override = factory


def get_provider():
    if _override is not None:
        return _override()
    cls = PROVIDERS.get(settings.AI_PROVIDER)
    if not cls:
        raise ProviderNotConfigured(f"Unknown AI_PROVIDER '{settings.AI_PROVIDER}'")
    return cls()


def provider_status():
    try:
        p = get_provider()
        return {"configured": True, "provider": p.name, "model": getattr(p, "model", "")}
    except ProviderNotConfigured as e:
        return {"configured": False, "provider": settings.AI_PROVIDER, "error": str(e)}
