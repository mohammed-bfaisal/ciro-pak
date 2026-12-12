"""AT-15. The worked example inputs from appendix 21.3 must give exactly the appendix numbers."""
import importlib.util
from pathlib import Path

from orchestrator.services import weights

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "worked_example.py"


def _compute():
    spec = importlib.util.spec_from_file_location("worked_example", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.compute()


def test_appendix_numbers():
    r = _compute()
    assert r["flood"] == {"credibility": 94.0, "urgency": 50.0, "priority": 81.4}
    assert r["heat"] == {"credibility": 65.0, "urgency": 6.7, "priority": 43.3}
    assert r["merge_m"] == 0.545
    assert r["preempt_gain"] == 95.0
    assert r["pressure"] == 46.2
    assert r["training_score"] == 55.9


def test_yaml_matches_builtin_priors():
    assert weights.load.__wrapped__(weights.PATH) == weights.DEFAULTS


def test_broken_yaml_falls_back(tmp_path):
    p = tmp_path / "w.yaml"
    p.write_text("priority: [unclosed", encoding="utf-8")
    assert weights.load.__wrapped__(p) == weights.DEFAULTS
