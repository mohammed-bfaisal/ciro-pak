import pytest
from fastapi import HTTPException

from orchestrator.app import require_token


def test_open_when_no_token_configured(monkeypatch):
    monkeypatch.delenv("API_TOKEN", raising=False)
    assert require_token(None) is None


def test_rejects_wrong_or_missing_token(monkeypatch):
    monkeypatch.setenv("API_TOKEN", "s3cret")
    with pytest.raises(HTTPException):
        require_token(None)
    with pytest.raises(HTTPException):
        require_token("nope")
    assert require_token("s3cret") is None
