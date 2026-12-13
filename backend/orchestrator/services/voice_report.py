"""Report an emergency by voice. Gemini listens to the clip, transcribes it in Urdu, Roman Urdu or English, and
extracts the incident. The place is resolved with the gazetteer, then Nominatim."""
from __future__ import annotations

import logging
from typing import Any

from . import gazetteer, gemini

logger = logging.getLogger(__name__)
TYPES = ["fire", "flood", "road_accident", "medical", "heat_emergency", "building_collapse", "power_outage", "crowd_unrest", "unknown"]
SEVERITIES = ["low", "medium", "high", "critical"]
MAX_BYTES = 6 * 1024 * 1024

SYSTEM = ('You are an emergency call taker in Pakistan. Listen to the caller. They may speak Urdu, Roman Urdu or English. '
          'Transcribe what they say, then extract only facts they stated. Reply with JSON only, '
          '{"transcript":"what was said, in the original language","english":"English translation",'
          '"language":"ur"|"en"|"mixed","type":one of ' + str(TYPES).replace("'", '"') + ','
          '"place":"the place or landmark named, else empty","injured":"what was said about injured people, else empty",'
          '"hazards":"hazards mentioned, else empty","severity":"low"|"medium"|"high"|"critical","summary":"one short sentence"}. '
          'If the clip has no clear human speech, such as silence, a tone, music or noise, return an empty transcript, '
          'type "unknown" and an empty summary. Never guess or invent a report that was not spoken.')


async def analyse(audio: bytes, mime: str, city: str = "karachi") -> dict[str, Any]:
    if not audio:
        return {"ok": False, "error": "empty audio"}
    if len(audio) > MAX_BYTES:
        return {"ok": False, "error": "clip too long, keep it under a minute"}
    if not gemini.available():
        return {"ok": False, "error": "no Gemini key on the server"}
    mime = (mime or "audio/wav").split(";")[0]
    if mime in ("audio/x-wav", "audio/wave"):
        mime = "audio/wav"
    try:
        out = await gemini.agenerate_media_json(SYSTEM, f"The caller is in or near {city.title()}, Pakistan.", audio, mime, max_tokens=900, timeout=30.0)
    except Exception as exc:
        detail = getattr(getattr(exc, "response", None), "text", "") or str(exc) or type(exc).__name__
        logger.warning("voice report failed, %s %s", exc, detail[:300])
        return {"ok": False, "error": "Gemini could not process the audio", "detail": detail[:200]}
    if not str(out.get("transcript") or "").strip():
        return {"ok": False, "error": "No speech heard in the clip, record again closer to the microphone"}
    t = out.get("type") if out.get("type") in TYPES else "unknown"
    sev = out.get("severity") if out.get("severity") in SEVERITIES else "medium"
    place_text = str(out.get("place") or "").strip()
    place = None
    for text in [place_text, str(out.get("english") or ""), str(out.get("transcript") or "")]:
        if text:
            try:
                place = gazetteer.resolve(text, city, allow_network=True)
            except Exception:
                place = None
            if place:
                break
    return {"ok": True, "model": out.get("_model"), "transcript": str(out.get("transcript") or "")[:1500],
            "english": str(out.get("english") or "")[:1500], "language": out.get("language"),
            "type": t, "severity": sev, "place": place_text, "injured": str(out.get("injured") or "")[:200],
            "hazards": str(out.get("hazards") or "")[:200], "summary": str(out.get("summary") or "")[:300],
            "location": ({"lat": place.lat, "lon": place.lon, "name": place.name, "source": place.source, "confidence": place.confidence} if place else None)}
