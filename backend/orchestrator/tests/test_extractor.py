import json
from pathlib import Path

import jsonschema
import pytest

from orchestrator.services import extractor as ex

GOLDEN = json.loads((Path(__file__).parent / "golden" / "extractor.json").read_text(encoding="utf-8"))


def _type_of(r):
    return r["type"]["value"] if r["type"] else "unknown"


def _injured_of(r):
    return int(r["injured"]["value"]) if r["injured"] else None


def test_golden_set_has_forty_transcripts():
    assert len(GOLDEN) == 40


def test_rule_output_matches_the_schema():
    for g in GOLDEN:
        jsonschema.validate(ex.rule_extract(g["transcript"]), ex.SCHEMA)


def test_golden_accuracy_meets_the_bar():
    """Pass bar 85 percent on type and injured (spec 6.4). Prints failures to ease tuning."""
    ok = total = 0
    misses = []
    for g in GOLDEN:
        r = ex.rule_extract(g["transcript"])
        for field, got, want in (("type", _type_of(r), g["type"]), ("injured", _injured_of(r), g["injured"])):
            total += 1
            if got == want:
                ok += 1
            else:
                misses.append((g["id"], field, got, want))
    acc = ok / total
    assert acc >= 0.85, f"accuracy {acc:.2f}, misses {misses}"


def test_location_and_numbers_are_traceable():
    for g in GOLDEN:
        r = ex.rule_extract(g["transcript"])
        clean, problems = ex.validate(r, g["transcript"])
        assert problems == []


def test_validator_drops_an_invented_location_and_number():
    fake = {"type": None, "hazards": None,
            "location": {"value": "Defence Phase 5", "confidence": 0.9, "source": "llm"},
            "injured": {"value": "7", "confidence": 0.9, "source": "llm"}}
    clean, problems = ex.validate(fake, "Aag lag gayi hai, madad karein")
    assert clean["location"] is None and clean["injured"] is None
    assert len(problems) == 2


def test_bad_model_output_is_retried_once_then_rules_answer():
    calls = []

    def llm(_t):
        calls.append(1)
        return {"nonsense": True}

    r = ex.extract("Tariq Road par accident hua hai, do log zakhmi hain", llm)
    assert len(calls) == 2
    assert _type_of(r) == "road_accident" and _injured_of(r) == 2


def test_good_model_output_is_kept_and_gaps_come_from_rules():
    def llm(_t):
        return {"type": {"value": "fire", "confidence": 0.9, "source": "llm:test"}, "location": None, "injured": None, "hazards": None}

    r = ex.extract("Fire near Zainab Market, two people injured", llm)
    assert r["type"]["source"] == "llm:test"
    assert _injured_of(r) == 2


def test_model_exception_never_breaks_the_call():
    def llm(_t):
        raise TimeoutError("slow")

    assert _type_of(ex.extract("flood in Korangi", llm)) == "flood"
