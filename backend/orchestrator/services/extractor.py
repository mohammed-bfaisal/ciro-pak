"""AG-2 extractor. Rules first, an optional language model second, a strict validator always.

Agent rules from the spec (6.2) that this file enforces
  1. Output validates against schemas/extraction.json. Invalid model output is retried once, then the rules answer.
  2. Every field carries confidence and source.
  3. Nothing is invented. Location and injured values MUST be a substring of the transcript, or they are dropped.
"""
from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any, Callable

import jsonschema

logger = logging.getLogger(__name__)

SCHEMA = json.loads((Path(__file__).resolve().parent.parent / "schemas" / "extraction.json").read_text(encoding="utf-8"))
FIELDS = ("type", "location", "injured", "hazards")

# Keyword lists in English, Roman Urdu and Urdu script. Order matters, the first type with a hit wins.
TYPE_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("building_collapse", ("collapse", "imarat gir", "imarat gir gayi", "malba", "roof fell", "chhat gir", "عمارت گر", "چھت گر")),
    ("fire", ("fire", "aag", "dhuan", "dhuaan", "smoke", "jal raha", "jalti", "blaze", "آگ", "دھواں")),
    ("flood", ("flood", "sailab", "paani bhar", "pani bhar", "water level", "barish ka pani", "سیلاب", "پانی بھر")),
    ("road_accident", ("accident", "hadsa", "hadsah", "takkar", "takra", "collision", "crash", "gaari ulat", "حادثہ", "ٹکر")),
    ("heat_emergency", ("heatstroke", "heat stroke", "loo lag", "garmi se", "sunstroke", "لو لگ")),
    ("power_outage", ("power outage", "bijli band", "bijli nahi", "blackout", "transformer", "بجلی بند")),
    ("crowd_unrest", ("riot", "jhagra", "fighting", "mob", "firing", "hungama", "ہنگامہ", "جھگڑا")),
    ("disease_cluster", ("diarrhoea", "diarrhea", "cholera", "dengue", "vomiting", "ulti", "epidemic", "outbreak")),
    ("medical", ("heart attack", "behosh", "unconscious", "saans", "breathing", "labor pain", "delivery", "seizure", "dil ka daura", "بے ہوش")),
]
TYPE_VALUE = {t: t for t, _ in TYPE_KEYWORDS}

NUMBER_WORDS = {
    "ek": 1, "one": 1, "do": 2, "two": 2, "teen": 3, "three": 3, "char": 4, "chaar": 4, "four": 4, "paanch": 5, "panch": 5, "five": 5,
    "chhe": 6, "che": 6, "six": 6, "saat": 7, "seven": 7, "aath": 8, "eight": 8, "nau": 9, "nine": 9, "das": 10, "ten": 10,
}
_NUM = r"(\d{1,3}|" + "|".join(sorted(NUMBER_WORDS, key=len, reverse=True)) + r")"
_INJ_WORD = r"(?:zakhmi|zakhami|injured|hurt|wounded|casualt\w*|زخمی)"
_PEOPLE = r"(?:log|logon|people|persons|person|afraad|afrad|banday|bande|bandey|bachay|bachche|children|kids|lok)"
INJURED_PATTERNS = [
    re.compile(rf"\b{_NUM}\s+(?:{_PEOPLE}\s+)?(?:bhi\s+)?(?:ko\s+)?{_INJ_WORD}", re.I),
    re.compile(rf"{_INJ_WORD}\s*(?:hain|hai|hue|huay|are|were|:)?\s*{_NUM}\b", re.I),
    re.compile(rf"\b{_NUM}\s+{_PEOPLE}\s+(?:are\s+|hain\s+)?(?:hurt|injured|trapped|phanse)", re.I),
]
LOCATION_PATTERN = re.compile(
    r"\b((?:[A-Z][\w'-]+\s+){1,3}(?:Road|Market|Chowrangi|Chowk|Bridge|Phase\s+\d+|Block\s+\w+|Sector\s+[A-Z]-?\d+|Town|Colony|Stop|Flyover|Underpass|Street|Mor|Bazaar|Hospital|Park|Society))\b"
)
HAZARD_KEYWORDS = ("gas", "cylinder", "petrol", "chemical", "electric", "wire", "trapped", "phanse", "bijli", "explosion", "dhamaka", "sparks", "crowd", "children", "bachay")


def _sub_span(text: str, m: re.Match[str], group: int = 0) -> tuple[str, list[int]]:
    s, e = m.span(group)
    return text[s:e], [s, e]


def rule_extract(transcript: str) -> dict[str, Any]:
    t = transcript or ""
    low = t.lower()
    out: dict[str, Any] = {k: None for k in FIELDS}

    for typ, words in TYPE_KEYWORDS:
        hits = [w for w in words if w in low]
        if hits:
            out["type"] = {"value": typ, "confidence": min(0.95, 0.7 + 0.1 * len(hits)), "source": "rules:keywords"}
            break

    for pat in INJURED_PATTERNS:
        m = pat.search(t)
        if m:
            token = next(g for g in m.groups() if g)
            n = int(token) if token.isdigit() else NUMBER_WORDS[token.lower()]
            tok_start = m.start(m.lastindex)
            out["injured"] = {"value": str(n), "confidence": 0.75, "source": "rules:injured", "span": [tok_start, tok_start + len(token)]}
            break

    m = LOCATION_PATTERN.search(t)
    if m:
        val, span = _sub_span(t, m, 1)
        out["location"] = {"value": val, "confidence": 0.7, "source": "rules:landmark", "span": span}

    found = [w for w in HAZARD_KEYWORDS if w in low]
    if found:
        out["hazards"] = {"value": ", ".join(found[:4]), "confidence": 0.6, "source": "rules:hazards"}
    return out


def validate(extraction: dict[str, Any], transcript: str) -> tuple[dict[str, Any], list[str]]:
    """Drop what cannot be traced. Returns the clean extraction and the reasons for each drop."""
    problems: list[str] = []
    clean = dict(extraction)
    low = (transcript or "").lower()
    loc = clean.get("location")
    if loc and loc["value"].lower() not in low:
        problems.append(f"location not in transcript: {loc['value']!r}")
        clean["location"] = None
    inj = clean.get("injured")
    if inj:
        v = inj["value"]
        words = [w for w, n in NUMBER_WORDS.items() if str(n) == v]
        traceable = bool(re.search(rf"(?<!\d){re.escape(v)}(?!\d)", low)) or any(re.search(rf"\b{w}\b", low) for w in words)
        if not traceable:
            problems.append(f"injured number not in transcript: {v!r}")
            clean["injured"] = None
    typ = clean.get("type")
    if typ and typ["value"] not in TYPE_VALUE and typ["value"] != "unknown":
        problems.append(f"unknown type {typ['value']!r}")
        clean["type"] = None
    return clean, problems


def extract(transcript: str, llm: Callable[[str], dict[str, Any]] | None = None) -> dict[str, Any]:
    """Run the optional model, validate, retry once, then fall back to rules (agent rule 1)."""
    if llm is not None:
        for attempt in (1, 2):
            try:
                raw = llm(transcript)
                jsonschema.validate(raw, SCHEMA)
                clean, problems = validate(raw, transcript)
                for p in problems:
                    logger.warning("extractor dropped a field on attempt %s, %s", attempt, p)
                for k in FIELDS:
                    if clean.get(k):
                        clean[k]["source"] = clean[k].get("source") or "llm"
                if any(clean.get(k) for k in FIELDS):
                    return _fill_from_rules(clean, transcript)
            except Exception as exc:  # a bad model answer must never break a call
                logger.warning("extractor model failed on attempt %s, %s", attempt, exc)
    return rule_extract(transcript)


def _fill_from_rules(clean: dict[str, Any], transcript: str) -> dict[str, Any]:
    """Keep model fields that passed. Fields the model left empty come from the rules."""
    fallback = rule_extract(transcript)
    return {k: clean.get(k) or fallback.get(k) for k in FIELDS}
