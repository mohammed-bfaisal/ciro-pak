from orchestrator.services.brief import BriefService, Snapshot, pressure_of, rule_brief, trend, valid

S = Snapshot(open_incidents=2, critical=1, waiting_for_unit=1, units_busy=9, units_total=24, unmet=2, required=5, mean_priority=62.3, top_incident="Flood, Lyari")


def test_pressure_matches_appendix():
    assert pressure_of(S) == 46.2


def test_rule_brief_is_three_valid_sentences():
    b = rule_brief(S)
    assert len(b["sentences"]) == 3 and b["generated_by"] == "rules" and valid(b, S)


def test_empty_city_brief():
    e = Snapshot(0, 0, 0, 0, 24, 0, 0, 0.0)
    assert len(rule_brief(e)["sentences"]) == 3 and valid(rule_brief(e), e)


def test_invented_number_is_rejected_then_falls_back():
    calls = []
    def llm(s):
        calls.append(1)
        return {"sentences": ["7 incidents are open.", "Units are busy.", "Pressure is high."], "generated_by": "llm"}
    b = BriefService(llm).get(S)
    assert len(calls) == 2 and b["generated_by"] == "rules"


def test_good_llm_output_is_used_and_cached():
    n = []
    def llm(s):
        n.append(1)
        return {"sentences": ["2 incidents are open, 1 critical.", "1 still waits for a unit.", "9 of 24 units are busy."], "generated_by": "free-model"}
    t = [0.0]
    svc = BriefService(llm, clock=lambda: t[0])
    assert svc.get(S)["generated_by"] == "free-model"
    svc.get(S)
    assert len(n) == 1
    t[0] = 121
    svc.get(S)
    assert len(n) == 2


def test_llm_crash_falls_back():
    def llm(s): raise RuntimeError("down")
    assert BriefService(llm).get(S)["generated_by"] == "rules"


def test_trend_arrow():
    h = [(0.0, 40.0)]
    assert trend(h, 600.0, 50.0) == 1
    assert trend(h, 600.0, 30.0) == -1
    assert trend(h, 600.0, 41.0) == 0
    assert trend([], 600.0, 50.0) == 0
