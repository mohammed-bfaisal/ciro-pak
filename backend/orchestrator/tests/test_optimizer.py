import random
import time

from orchestrator.services.optimizer import Inc, Unit, gain, needed_types, plan


def eta_from(table):
    return lambda u, i: table.get((u, i), 600.0)


def test_needed_types_fills_slots_from_assigned_units():
    inc = Inc("a", "fire", 80, "critical", assigned=(("f1", "fire_truck"),))
    assert needed_types(inc) == ["ambulance", "police_unit", "ambulance"]


def test_dispatch_picks_lowest_eta_not_nearest_id():
    units = [Unit("amb-1", "ambulance"), Unit("amb-2", "ambulance")]
    s = plan([Inc("i", "medical", 60)], units, eta_from({("amb-1", "i"): 400, ("amb-2", "i"): 90}))
    assert [(x.kind, x.unit_id) for x in s] == [("dispatch", "amb-2")]


def test_at_05_critical_fire_with_no_free_truck_preempts_with_both_sides_in_words():
    incs = [Inc("fire", "fire", 95, "low", label="the Saddar fire"), Inc("heat", "heat_emergency", 30, "low", label="the DHA heat call")]
    units = [Unit("f1", "fire_truck", "en_route", "Fire 1", job="heat")]
    s = plan(incs, units, eta_from({("f1", "fire"): 120, ("f1", "heat"): 300}))
    p = [x for x in s if x.kind == "preempt"]
    assert len(p) == 1 and p[0].from_incident_id == "heat" and p[0].gain and p[0].gain > 0
    assert "Pull Fire 1 from the DHA heat call to the Saddar fire" in p[0].reason
    assert "sooner" in p[0].reason and "waits" in p[0].reason


def test_no_preempt_from_an_equal_or_higher_priority_incident():
    incs = [Inc("a", "fire", 50, "low"), Inc("b", "fire", 80, "low")]
    units = [Unit("f1", "fire_truck", "en_route", job="b")]
    assert plan(incs, units, eta_from({})) == []


def test_no_preempt_when_gain_is_not_positive():
    incs = [Inc("hi", "fire", 51, "low"), Inc("lo", "fire", 50, "low")]
    units = [Unit("f1", "fire_truck", "en_route", job="lo")]
    assert [x for x in plan(incs, units, eta_from({("f1", "hi"): 1700, ("f1", "lo"): 100})) if x.kind == "preempt"] == []


def test_gain_formula_matches_hand_calculation():
    # 0.9 * (1800 - 120) - 0.3 * 300 - 120 = 1512 - 90 - 120 = 1302
    assert abs(gain(90, 1800, 120, 30, 300) - 1302) < 1e-9


def _random_case(rng, n_inc=12, n_unit=40):
    types = ["fire", "flood", "road_accident", "medical", "heat_emergency", "building_collapse"]
    utypes = ["ambulance", "fire_truck", "rescue_team", "police_unit", "water_tanker", "medical_outreach"]
    incs = [Inc(f"i{k}", rng.choice(types), rng.uniform(5, 100), rng.choice(["low", "medium", "high", "critical"]), f"inc {k}") for k in range(n_inc)]
    units = []
    for k in range(n_unit):
        st = rng.choice(["available", "available", "returning", "en_route", "on_scene"])
        units.append(Unit(f"u{k}", rng.choice(utypes), st, f"U{k}", job=rng.choice(incs).id if st in ("en_route", "on_scene") else None))
    table = {(u.id, i.id): rng.uniform(30, 1500) for u in units for i in incs}
    return incs, units, eta_from(table)


def test_property_pure_and_never_double_books_or_uses_busy_free_units():
    for seed in range(60):
        rng = random.Random(seed)
        incs, units, eta = _random_case(rng)
        a, b = plan(incs, units, eta), plan(incs, units, eta)
        assert a == b                                   # pure
        ids = [s.unit_id for s in a]
        assert len(ids) == len(set(ids))                # one unit, one suggestion
        by = {u.id: u for u in units}
        pr = {i.id: i.priority for i in incs}
        for s in a:
            if s.kind == "dispatch":
                assert by[s.unit_id].status in ("available", "returning")
            else:
                assert by[s.unit_id].status not in ("available", "returning")
                assert pr[s.from_incident_id] < pr[s.incident_id] and s.gain > 0


def test_fr_opt_001_runs_under_200_ms_for_30_incidents_and_120_units():
    rng = random.Random(7)
    incs, units, eta = _random_case(rng, 30, 120)
    t = time.perf_counter()
    plan(incs, units, eta)
    assert time.perf_counter() - t < 0.2
