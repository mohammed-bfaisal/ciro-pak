import asyncio

from orchestrator.services import firestore_sink


def test_disabled_by_default(monkeypatch):
    monkeypatch.delenv("FIRESTORE_ENABLED", raising=False)
    assert firestore_sink.enabled() is False
    asyncio.run(firestore_sink.mirror("s1", {"seq": 1}))


def test_failure_switches_sink_off(monkeypatch):
    monkeypatch.setenv("FIRESTORE_ENABLED", "1")
    monkeypatch.setattr(firestore_sink, "_dead", False)
    def boom(shift, ev):
        raise RuntimeError("no credentials")
    monkeypatch.setattr(firestore_sink, "_write_sync", boom)
    asyncio.run(firestore_sink.mirror("s1", {"seq": 1}))
    assert firestore_sink.enabled() is False
    monkeypatch.setattr(firestore_sink, "_dead", False)


def test_writes_document_path(monkeypatch):
    monkeypatch.setenv("FIRESTORE_ENABLED", "1")
    monkeypatch.setattr(firestore_sink, "_dead", False)
    calls = []
    monkeypatch.setattr(firestore_sink, "_write_sync", lambda shift, ev: calls.append((shift, ev["seq"])))
    asyncio.run(firestore_sink.mirror("shiftA", {"seq": 7}))
    assert calls == [("shiftA", 7)]
