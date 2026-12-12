from orchestrator.services import gazetteer as gz


def test_every_entry_is_flagged_and_inside_pakistan():
    for e in gz._load():
        assert 23.5 < e["lat"] < 34.5 and 60 < e["lon"] < 78
        assert e["verified"] is False and "ASSUMPTION" in e["origin"]


def test_exact_alias_resolves_with_the_city_hint():
    p = gz.resolve("Tariq Road par accident", "karachi")
    assert p and p.name == "Tariq Road" and p.source == "gazetteer"


def test_longest_alias_wins():
    assert gz.resolve("fire in north nazimabad", "karachi").name == "North Nazimabad"


def test_sector_names_and_urdu_script_resolve():
    assert gz.resolve("F-8 mein aag", "islamabad").name == "F-8 Markaz"
    assert gz.resolve("صدر میں دھماکہ", "karachi").name == "Saddar"


def test_city_hint_does_not_block_other_city_matches():
    assert gz.resolve("Faisal Masjid ke paas", "karachi").city == "islamabad"


def test_unknown_place_is_none_and_network_is_off_by_default():
    calls = []
    assert gz.resolve("some tiny lane nobody knows", "karachi", fetch=lambda q: calls.append(q) or []) is None
    assert calls == []


def test_nominatim_is_used_when_allowed_cached_and_labelled():
    calls = []

    def fetch(q):
        calls.append(q)
        return [{"display_name": "Lane 5, Karachi", "lat": "24.9", "lon": "67.1"}]

    lim = gz.RateLimiter(now=lambda: 0.0, sleep=lambda s: None)
    gz._cache.clear()
    a = gz.resolve("Lane 5 Mansehra Colony", "karachi", allow_network=True, fetch=fetch, limiter=lim)
    b = gz.resolve("Lane 5 Mansehra Colony", "karachi", allow_network=True, fetch=fetch, limiter=lim)
    assert a and a.source == "nominatim" and a.confidence == 0.5
    assert a == b and len(calls) == 1


def test_network_failure_returns_none_and_is_not_cached():
    gz._cache.clear()

    def boom(q):
        raise TimeoutError()

    assert gz.resolve("Quiet Street X", "karachi", allow_network=True, fetch=boom, limiter=gz.RateLimiter(now=lambda: 0.0, sleep=lambda s: None)) is None
    assert ("quiet street x", "karachi") not in gz._cache


def test_rate_limiter_spaces_calls_one_second_apart():
    t = [0.0]
    sleeps = []
    lim = gz.RateLimiter(interval=1.0, now=lambda: t[0], sleep=lambda s: (sleeps.append(s), t.__setitem__(0, t[0] + s)))
    lim.wait()
    t[0] += 0.3
    lim.wait()
    assert sleeps and abs(sleeps[0] - 0.7) < 1e-9
