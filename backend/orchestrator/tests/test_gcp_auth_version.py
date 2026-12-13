import json

from fastapi.testclient import TestClient

from orchestrator.app import create_app
from orchestrator.services import bigquery_sink, firestore_sink, gcp_auth


def test_defaults_leave_cloud_run_untouched(monkeypatch):
    for k in ("GCP_SERVICE_ACCOUNT_JSON", "FIRESTORE_NAMESPACE", "BIGQUERY_TABLE"):
        monkeypatch.delenv(k, raising=False)
    assert gcp_auth.credentials() is None
    assert gcp_auth.namespace() == ""
    assert gcp_auth.bigquery_table() == "agent_runs"


def test_namespace_and_table_keep_a_second_deployment_separate(monkeypatch):
    monkeypatch.setenv("FIRESTORE_NAMESPACE", "vercel_")
    monkeypatch.setenv("BIGQUERY_TABLE", "agent_runs_vercel")
    monkeypatch.setenv("GOOGLE_CLOUD_PROJECT", "proj")
    assert gcp_auth.namespace() + "agent_runs" == "vercel_agent_runs"
    assert bigquery_sink._table_id() == "proj.ciro.agent_runs_vercel"


def test_firestore_collection_names_use_the_namespace(monkeypatch):
    names = []

    class Doc:
        def set(self, _v): pass
        def collection(self, n): names.append(n); return self
        def document(self, _d): return self

    class Client:
        def collection(self, n): names.append(n); return Doc()

    monkeypatch.setattr(firestore_sink, "_get_client", lambda: Client())
    monkeypatch.setenv("FIRESTORE_NAMESPACE", "vercel_")
    firestore_sink._save_run_sync({"run_id": "r1"})
    firestore_sink._write_sync("live", {"seq": 1})
    assert names[0] == "vercel_agent_runs" and "vercel_shifts" in names
    monkeypatch.delenv("FIRESTORE_NAMESPACE")
    names.clear()
    firestore_sink._save_run_sync({"run_id": "r1"})
    assert names == ["agent_runs"]


def test_bad_service_account_json_raises_so_the_sink_switches_itself_off(monkeypatch):
    monkeypatch.setenv("GCP_SERVICE_ACCOUNT_JSON", json.dumps({"type": "service_account"}))
    try:
        gcp_auth.credentials()
    except Exception:
        return
    raise AssertionError("expected an error for an incomplete key")


def test_version_endpoint(monkeypatch):
    monkeypatch.setenv("GIT_SHA", "abc1234def")
    monkeypatch.delenv("VERCEL", raising=False)
    r = TestClient(create_app()).get("/api/version")
    assert r.status_code == 200 and r.json()["sha"] == "abc1234"
