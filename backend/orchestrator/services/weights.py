"""Loads config_weights.yaml (spec 21.1, T-40). Missing or broken files fall back to the built in priors."""
from __future__ import annotations

import functools
from pathlib import Path

import yaml

PATH = Path(__file__).resolve().parent.parent / "config_weights.yaml"

DEFAULTS: dict = {
    "priority": {"w_S": 0.55, "w_C": 0.2, "w_U": 0.25},
    "deadline_min": {"critical": 4, "high": 8, "medium": 15, "low": 30},
    "reliability": {"call_first": 0.5, "call_other": 0.4, "camera_match": 0.8, "field": 0.9, "social": 0.2, "sensor": 0.3},
    "contradiction": {"camera_nothing": 0.15, "operator_no_match": 0.3, "caller_recants": 0.4},
    "preempt_theta_s": 120,
    "merge": {"max_distance_m": 400, "max_gap_min": 15, "threshold": 0.5},
    "vision": {"frames": 5, "min_hits": 3, "min_mean_conf": 0.4, "radius_m": 600, "cone_deg": 45},
    "pressure": {"w_unmet": 50, "w_priority": 30, "w_busy": 20},
}


@functools.lru_cache(maxsize=1)
def load(path: Path = PATH) -> dict:
    out = {k: (dict(v) if isinstance(v, dict) else v) for k, v in DEFAULTS.items()}
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except (OSError, yaml.YAMLError):
        return out
    for k, v in data.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k].update(v)
        elif k in out:
            out[k] = v
    return out
