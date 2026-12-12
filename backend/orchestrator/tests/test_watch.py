import asyncio

from orchestrator.services.watch import COOLDOWN_S, WatchLoop, frames_per_second, seconds_per_camera

CAMS = [{"id": f"c{i}", "label": f"Cam {i}", "lat": 24.8, "lon": 67.0, "licence": "demo"} for i in range(3)]


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def make(analysis, cams=CAMS, clock=None):
    out = []
    async def analyse(cam): 
        a = analysis(cam)
        if isinstance(a, Exception): raise a
        return a
    async def emit(s): out.append(s)
    t = [0.0]
    loop = WatchLoop(cams, analyse, emit, clock=clock or (lambda: t[0]))
    return loop, out, t


def test_spec_arithmetic():
    assert frames_per_second() == 2.0
    assert seconds_per_camera(8) == 4.0


def test_unlicensed_camera_never_sampled():
    seen = []
    loop, _, _ = make(lambda c: seen.append(c["id"]) or {"flagged_type": "none"}, cams=CAMS + [{"id": "x", "lat": 0, "lon": 0}])
    for _ in range(8): run(loop.step())
    assert "x" not in seen and set(seen) == {"c0", "c1", "c2"}


def test_hit_becomes_new_incident_suggestion_only():
    loop, out, _ = make(lambda c: {"flagged_type": "fire", "confidence": 0.8})
    s = run(loop.step())
    assert s["kind"] == "new_incident" and s["status"] == "open" and out == [s]
    assert "incident_id" not in s["payload"]


def test_low_confidence_and_none_are_ignored():
    loop, out, _ = make(lambda c: {"flagged_type": "fire", "confidence": 0.3})
    assert run(loop.step()) is None and out == []


def test_pauses_during_verify_then_resumes():
    calls = []
    loop, _, _ = make(lambda c: calls.append(1) or {"flagged_type": "none"})
    loop.verify_started()
    assert run(loop.step()) is None and calls == []
    loop.verify_finished()
    run(loop.step())
    assert calls == [1]


def test_cooldown_blocks_repeat_then_allows():
    loop, out, t = make(lambda c: {"flagged_type": "fire", "confidence": 0.9}, cams=CAMS[:1])
    run(loop.step()); run(loop.step())
    assert len(out) == 1
    t[0] += COOLDOWN_S + 1
    run(loop.step())
    assert len(out) == 2


def test_dead_camera_does_not_stop_the_loop():
    loop, out, _ = make(lambda c: RuntimeError("down") if c["id"] == "c0" else {"flagged_type": "fire", "confidence": 0.9})
    for _ in range(3): run(loop.step())
    assert "c0" in loop.errors and len(out) == 2
