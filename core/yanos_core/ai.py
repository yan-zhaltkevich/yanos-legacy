"""AI providers called with the user's OWN key (the key never goes back to the browser).

chat(provider, key, model, system, messages) -> text. A message is {"role": "user"|"assistant", "text": str,
"image": base64 (optional), "mime": "image/jpeg"}. json_mode asks the model for a JSON object.
"""
from __future__ import annotations

import contextvars
import json
import re

import httpx

PROVIDERS = {
    "gemini": {"title": "Google Gemini", "models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.5-flash-lite"],
               "key_url": "https://aistudio.google.com/apikey"},
    "openai": {"title": "OpenAI", "models": ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini"],
               "key_url": "https://platform.openai.com/api-keys"},
    "anthropic": {"title": "Anthropic Claude", "models": ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-4-5-20251001"],
                  "key_url": "https://console.anthropic.com/settings/keys"},
    "openrouter": {"title": "OpenRouter", "models": ["google/gemini-2.5-flash", "openai/gpt-4.1-mini",
                                                     "anthropic/claude-sonnet-5-5"],
                   "key_url": "https://openrouter.ai/keys"},
}
TIMEOUT = httpx.Timeout(90, connect=10)


class AIError(Exception):
    pass


def _err(r: httpx.Response) -> AIError:
    try:
        body = r.json()
        msg = (body.get("error") or {}).get("message") if isinstance(body.get("error"), dict) else body.get("error")
        msg = msg or body.get("message") or r.text[:300]
    except ValueError:
        msg = r.text[:300]
    return AIError(f"HTTP {r.status_code}: {msg}")


USAGE: contextvars.ContextVar[dict | None] = contextvars.ContextVar("ai_usage", default=None)


def track() -> dict:
    """Count the tokens of the AI calls made from here on (in this task): {"in": last prompt, "out": answers, "spent": all}."""
    u = {"in": 0, "out": 0, "spent": 0, "calls": 0}
    USAGE.set(u)
    return u


def _count(prompt: int, answer: int) -> None:
    u = USAGE.get()
    if u is not None:
        u["in"], u["out"], u["spent"], u["calls"] = int(prompt), u["out"] + int(answer), u["spent"] + int(prompt) + int(answer), u["calls"] + 1


GALLERY_SYSTEM = """You look at a contact sheet: {n} numbered photos of one album (the number is in the top-left corner of each).
The album is called "{album}". Write in {lang}. Answer with one JSON object only:
{shape}
Captions: up to 8 words, warm and concrete, about what is really visible (place type, activity, mood, food, nature).
Never invent names of people, exact places or dates you can not see. No emoji, no hashtags."""
GALLERY_SHAPES = {
    "album": '{{"title": "album title, up to 4 words", "subtitle": "one short line", "cover": <number of the best cover photo>, "captions": {{"<number>": "caption", ...}}}}',
    "title": '{{"title": "album title, up to 4 words", "subtitle": "one short line", "cover": <number of the best cover photo>}}',
    "captions": '{{"captions": {{"<number>": "caption", ...}}}}',
}


async def chat(provider: str, key: str, model: str, system: str, messages: list[dict],
               max_tokens: int = 1500, json_mode: bool = False, client: httpx.AsyncClient | None = None) -> str:
    if provider not in PROVIDERS:
        raise AIError(f"unknown provider {provider}")
    model = model or PROVIDERS[provider]["models"][0]
    own = client is None
    client = client or httpx.AsyncClient(timeout=TIMEOUT)
    try:
        if provider == "gemini":
            return await _gemini(client, key, model, system, messages, max_tokens, json_mode)
        if provider == "anthropic":
            return await _anthropic(client, key, model, system, messages, max_tokens, json_mode)
        base = "https://openrouter.ai/api/v1" if provider == "openrouter" else "https://api.openai.com/v1"
        return await _openai(client, base, key, model, system, messages, max_tokens, json_mode)
    except httpx.HTTPError as e:
        raise AIError(f"network: {type(e).__name__}") from None
    finally:
        if own:
            await client.aclose()


async def _gemini(client, key, model, system, messages, max_tokens, json_mode) -> str:
    contents = []
    for m in messages:
        parts = [{"text": m.get("text", "")}]
        if m.get("image"):
            parts.append({"inline_data": {"mime_type": m.get("mime", "image/jpeg"), "data": m["image"]}})
        contents.append({"role": "model" if m["role"] == "assistant" else "user", "parts": parts})
    body = {"contents": contents, "generationConfig": {"maxOutputTokens": max_tokens}}
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}
    if json_mode:
        body["generationConfig"]["responseMimeType"] = "application/json"
    if model.startswith("gemini-2.5-flash"):   # thinking tokens count against maxOutputTokens; quick answers do not need them
        body["generationConfig"]["thinkingConfig"] = {"thinkingBudget": 0}
    r = await client.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                          headers={"x-goog-api-key": key}, json=body)
    if r.status_code != 200:
        raise _err(r)
    meta = r.json().get("usageMetadata") or {}
    _count(meta.get("promptTokenCount") or 0, (meta.get("candidatesTokenCount") or 0) + (meta.get("thoughtsTokenCount") or 0))
    cands = r.json().get("candidates") or []
    if not cands:
        raise AIError("empty answer")
    return "".join(p.get("text", "") for p in cands[0].get("content", {}).get("parts", []))


async def _anthropic(client, key, model, system, messages, max_tokens, json_mode) -> str:
    msgs = []
    for m in messages:
        content = []
        if m.get("image"):
            content.append({"type": "image", "source": {"type": "base64", "media_type": m.get("mime", "image/jpeg"),
                                                        "data": m["image"]}})
        content.append({"type": "text", "text": m.get("text", "")})
        msgs.append({"role": m["role"], "content": content})
    sys = system + ("\nAnswer with a single JSON object only." if json_mode else "")
    r = await client.post("https://api.anthropic.com/v1/messages",
                          headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
                          json={"model": model, "max_tokens": max_tokens, "system": sys, "messages": msgs})
    if r.status_code != 200:
        raise _err(r)
    use = r.json().get("usage") or {}
    _count((use.get("input_tokens") or 0) + (use.get("cache_read_input_tokens") or 0) + (use.get("cache_creation_input_tokens") or 0), use.get("output_tokens") or 0)
    return "".join(b.get("text", "") for b in r.json().get("content", []) if b.get("type") == "text")


async def _openai(client, base, key, model, system, messages, max_tokens, json_mode) -> str:
    msgs = [{"role": "system", "content": system}] if system else []
    for m in messages:
        if m.get("image"):
            content = [{"type": "text", "text": m.get("text", "")},
                       {"type": "image_url", "image_url": {"url": f"data:{m.get('mime', 'image/jpeg')};base64,{m['image']}"}}]
        else:
            content = m.get("text", "")
        msgs.append({"role": m["role"], "content": content})
    body = {"model": model, "messages": msgs, "max_completion_tokens": max_tokens}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    r = await client.post(f"{base}/chat/completions", headers={"authorization": f"Bearer {key}"}, json=body)
    if r.status_code != 200:
        raise _err(r)
    use = r.json().get("usage") or {}
    _count(use.get("prompt_tokens") or 0, use.get("completion_tokens") or 0)
    return r.json()["choices"][0]["message"]["content"] or ""


_SKIP = re.compile(r"embed|whisper|tts|audio|realtime|transcribe|dall-e|image|moderation|search|computer-use|davinci|babbage|aqa|imagen|veo|learnlm|robotics", re.I)


async def list_models(provider: str, key: str) -> list[str]:
    """Chat models this key can use, newest/most useful first (also proves that the key works)."""
    async with httpx.AsyncClient(timeout=httpx.Timeout(20, connect=10)) as client:
        try:
            if provider == "gemini":
                r = await client.get("https://generativelanguage.googleapis.com/v1beta/models", params={"pageSize": 200},
                                     headers={"x-goog-api-key": key})
                if r.status_code != 200:
                    raise _err(r)
                ids = [m["name"].removeprefix("models/") for m in r.json().get("models", [])
                       if "generateContent" in m.get("supportedGenerationMethods", [])]
            elif provider == "anthropic":
                r = await client.get("https://api.anthropic.com/v1/models", params={"limit": 100},
                                     headers={"x-api-key": key, "anthropic-version": "2023-06-01"})
                if r.status_code != 200:
                    raise _err(r)
                ids = [m["id"] for m in r.json().get("data", [])]
            elif provider in ("openai", "openrouter"):
                base = "https://openrouter.ai/api/v1" if provider == "openrouter" else "https://api.openai.com/v1"
                r = await client.get(f"{base}/models", headers={"authorization": f"Bearer {key}"})
                if r.status_code != 200:
                    raise _err(r)
                ids = [m["id"] for m in r.json().get("data", [])]
                if provider == "openai":
                    ids = [i for i in ids if re.match(r"^(gpt-|o\d|chatgpt-)", i)]
            else:
                raise AIError(f"unknown provider {provider}")
        except httpx.HTTPError as e:
            raise AIError(f"network: {type(e).__name__}") from None
    ids = [i for i in dict.fromkeys(ids) if not _SKIP.search(i)]
    known = PROVIDERS[provider]["models"]
    return sorted(ids, key=lambda i: (known.index(i) if i in known else len(known), "preview" in i or "exp" in i, i))[:150]


def parse_json(text: str) -> dict:
    """Models sometimes wrap JSON in ``` fences or add a sentence; take the outermost object."""
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        raise AIError("no JSON in answer")
    try:
        return json.loads(text[start:end + 1])
    except ValueError as e:
        raise AIError(f"bad JSON: {e}") from None


CALORIES_SYSTEM = (
    "You are a nutrition assistant. Estimate the food in the user's description and/or photo. "
    "Return JSON: {\"items\": [{\"name\": str, \"grams\": number, \"kcal\": number, \"protein\": number, "
    "\"fat\": number, \"carbs\": number, \"fiber\": number, \"sugar\": number}], \"note\": str}. "
    "Split the meal into separate foods (one item per food). The note says briefly what was assumed. "
    "Names and note in the language: {lang}. "
    "Use realistic portion sizes when grams are not given. Numbers only, no units."
)
