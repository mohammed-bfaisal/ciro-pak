"""AG-3 gazetteer lookup with a polite Nominatim fallback (spec 6.1, task T-23).

Order of work: exact alias in the landmark file, then Nominatim if allowed, then None.
None is a valid answer, the console shows it as an amber "Unknown" (agent rule 3). Nothing is ever
guessed from the city centre here.

Nominatim usage policy asks for at most one request per second, a real User-Agent and caching, so this file does all three.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

DATA = Path(__file__).resolve().parent.parent / "data" / "gazetteer.json"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = os.getenv("NOMINATIM_USER_AGENT", "ciro-pak-hackathon/0.1 (training project)")
MIN_INTERVAL_S = 1.0


@dataclass(frozen=True)
class Place:
    name: str
    city: str
    lat: float
    lon: float
    confidence: float
    source: str  # "gazetteer" or "nominatim"


def _norm(s: str) -> str:
    return re.sub(r"[\s\-_,.]+", " ", s.lower()).strip()


def _load() -> list[dict]:
    return json.loads(DATA.read_text(encoding="utf-8"))


_INDEX: list[tuple[str, dict]] | None = None


def _index() -> list[tuple[str, dict]]:
    global _INDEX
    if _INDEX is None:
        pairs = [(_norm(a), e) for e in _load() for a in e["aliases"] + [e["name"]]]
        # Longest alias first, so "north nazimabad" wins over "nazimabad".
        _INDEX = sorted(pairs, key=lambda p: -len(p[0]))
    return _INDEX


class RateLimiter:
    """At most one call per interval. The clock and sleep are injectable so tests do not wait."""

    def __init__(self, interval: float = MIN_INTERVAL_S, now: Callable[[], float] = time.monotonic, sleep: Callable[[float], None] = time.sleep):
        self.interval, self._now, self._sleep = interval, now, sleep
        self._last = -1e9
        self._lock = threading.Lock()

    def wait(self) -> None:
        with self._lock:
            gap = self._now() - self._last
            if gap < self.interval:
                self._sleep(self.interval - gap)
            self._last = self._now()


_cache: dict[tuple[str, str], Place | None] = {}
_limiter = RateLimiter()
Fetcher = Callable[[str], list[dict]]


def _http_fetch(query: str) -> list[dict]:
    import httpx

    r = httpx.get(NOMINATIM_URL, params={"q": query, "format": "json", "limit": 1, "countrycodes": "pk"}, headers={"User-Agent": USER_AGENT}, timeout=6.0)
    r.raise_for_status()
    return r.json()


def lookup_gazetteer(text: str, city: str | None = None) -> Place | None:
    t = f" {_norm(text)} "
    for alias, e in _index():
        if city and e["city"] != city:
            continue
        if f" {alias} " in t:
            return Place(e["name"], e["city"], e["lat"], e["lon"], 0.85 if e.get("verified") else 0.7, "gazetteer")
    return None


def resolve(text: str, city: str = "karachi", allow_network: bool | None = None, fetch: Fetcher | None = None, limiter: RateLimiter | None = None) -> Place | None:
    """Gazetteer first, Nominatim second. Network use is off unless CIRO_ALLOW_NOMINATIM=1 or allow_network is True."""
    hit = lookup_gazetteer(text, city) or lookup_gazetteer(text)
    if hit:
        return hit
    allowed = allow_network if allow_network is not None else os.getenv("CIRO_ALLOW_NOMINATIM") == "1"
    if not allowed or not text.strip():
        return None
    key = (_norm(text), city)
    if key in _cache:
        return _cache[key]
    place: Place | None = None
    try:
        (limiter or _limiter).wait()
        rows = (fetch or _http_fetch)(f"{text}, {city.title()}, Pakistan")
        if rows:
            r = rows[0]
            place = Place(str(r.get("display_name", text))[:80], city, float(r["lat"]), float(r["lon"]), 0.5, "nominatim")
    except Exception:
        place = None  # a failed lookup is not cached, so a later call can retry
        return None
    _cache[key] = place
    return place
