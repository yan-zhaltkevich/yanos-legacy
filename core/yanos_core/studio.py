"""Studio for AI agents: pictures generated with the person's own AI key.

Gemini "nano banana" (gemini-2.5-flash-image) takes a prompt and, optionally, a sketch to redraw; OpenAI (gpt-image-1)
takes a prompt. The result comes back as base64; the studio page saves it into the project's Drive folder. Keys stay in
the YanOS key store (encrypted), never in the page. The agent's own steps are kept as docs studio/log by the page.
"""
from __future__ import annotations

import base64

import httpx

from . import ai

GEMINI_IMAGE = "gemini-2.5-flash-image"
OPENAI_IMAGE = "gpt-image-1"
MAX_SKETCH = 4 * 1024 * 1024


async def generate(provider: str, key: str, prompt: str, sketch: bytes | None = None, mime: str = "image/png") -> tuple[bytes, str]:
    prompt = prompt.strip()[:4000]
    if not prompt:
        raise ai.AIError("empty_prompt")
    async with httpx.AsyncClient(timeout=120) as c:
        if provider == "gemini":
            parts: list[dict] = [{"text": prompt}]
            if sketch:
                parts.append({"inline_data": {"mime_type": mime, "data": base64.b64encode(sketch).decode()}})
            r = await c.post(f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_IMAGE}:generateContent",
                             headers={"x-goog-api-key": key},
                             json={"contents": [{"parts": parts}], "generationConfig": {"responseModalities": ["IMAGE", "TEXT"]}})
            if r.status_code != 200:
                raise ai._err(r)
            for cand in r.json().get("candidates") or []:
                for p in (cand.get("content") or {}).get("parts") or []:
                    d = p.get("inline_data") or p.get("inlineData")
                    if d and d.get("data"):
                        return base64.b64decode(d["data"]), d.get("mime_type") or d.get("mimeType") or "image/png"
            raise ai.AIError("no_image")
        if provider == "openai":
            r = await c.post("https://api.openai.com/v1/images/generations", headers={"authorization": f"Bearer {key}"},
                             json={"model": OPENAI_IMAGE, "prompt": prompt, "size": "1024x1024"})
            if r.status_code != 200:
                raise ai._err(r)
            item = (r.json().get("data") or [{}])[0]
            if item.get("b64_json"):
                return base64.b64decode(item["b64_json"]), "image/png"
            raise ai.AIError("no_image")
    raise ai.AIError("provider_has_no_images")
