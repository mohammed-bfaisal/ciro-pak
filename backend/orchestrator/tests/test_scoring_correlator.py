import pytest

from orchestrator.services import correlator as co
from orchestrator.services import scoring as sc


def test_credibility_noisy_or_and_penalties():
    # one first caller 0.5, a second caller 0.4 gives 1 - 0.5*0.6 = 0.7
    assert sc.credibility(["call_first"]).score == 50.0
    assert sc.credibility(["call_first", "call_other"]).score == 70.0
    # add a confirmed camera 0.8 -> 1 - 0.5*0.6*0.2 = 0.94
    assert sc.credibility(["call_first", "call_other", "camera_match"]).score == 94.0
    # a recanting caller takes 0.40 off
    assert sc.credibility(["call_first", "call_other"], ["caller_recants"]).score == 30.0


def test_credibility_never_negative_and_zero_without_signals():
    assert sc.credibility([], ["operator_no_match"]).score == 0.0
    assert sc.credibility(["social"], ["caller_recants", "operator_no_match"]).score == 0.0


def test_credibility_gives_a_reason_per_signal():
    r = sc.credibility(["call_first", "camera_match"], ["camera_sees_nothing"])
    assert len(r.reasons) == 3 and r.reasons[0].startswith("+") and r.reasons[2].startswith("-")


@pytest.mark.parametrize("s,secs", [(90, 240), (85, 240), (84, 480), (65, 480), (64, 900), (40, 900), (39, 1800), (0, 1800)])
def test_deadline_bands(s, secs):
    assert sc.deadline_seconds(s) == secs


def test_urgency_and_priority_hand_calculation():
    assert sc.urgency(120, 90) == 50.0           # 120 of 240
    assert sc.urgency(9999, 90) == 100.0
    # S 90, C 70, U 50 -> 0.55*90 + 0.2*70 + 0.25*50 = 49.5 + 14 + 12.5 = 76
    assert sc.priority(90, 70, 120) == 76.0
    assert sc.priority(100, 100, 99999) == 100.0


def test_f03_at_04_same_fire_200m_away_three_minutes_later_merges():
    inc = co.Open("i2", "fire", 24.8607, 67.0200, 0.0, "the Zainab Market fire")
    # about 200 m north
    sig = co.Signal("fire", 24.8607 + 200 / 111320, 67.0200, 180.0)
    v = co.correlate(sig, [inc])
    assert v.action == "merge" and v.incident_id == "i2"
    # 0.6*(1-0.5) + 0.4*(1-0.2) = 0.3 + 0.32 = 0.62
    assert abs(v.score - 0.62) < 0.01
    assert "the Zainab Market fire" in v.reason


def test_far_or_late_or_different_signals_make_a_new_incident():
    inc = co.Open("i1", "fire", 24.86, 67.02, 0.0)
    assert co.correlate(co.Signal("fire", 24.86 + 500 / 111320, 67.02, 60.0), [inc]).action == "new"
    assert co.correlate(co.Signal("fire", 24.86, 67.02, 16 * 60.0), [inc]).action == "new"
    assert co.correlate(co.Signal("flood", 24.86, 67.02, 60.0), [inc]).action == "new"


def test_phone_confusions_are_compatible_and_best_match_wins():
    a = co.Open("a", "road_accident", 24.86, 67.02, 0.0)
    b = co.Open("b", "medical", 24.86 + 300 / 111320, 67.02, 0.0)
    v = co.correlate(co.Signal("medical", 24.86, 67.02, 30.0), [b, a])
    assert v.action == "merge" and v.incident_id == "a"


def test_correlate_is_pure():
    inc = [co.Open("a", "fire", 24.86, 67.02, 0.0)]
    s = co.Signal("fire", 24.8601, 67.02, 60.0)
    assert co.correlate(s, inc) == co.correlate(s, inc)
