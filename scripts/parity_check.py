#!/usr/bin/env python3
"""Compares two CIRO deployments and says whether they behave the same.

Usage  python scripts/parity_check.py https://google-cloud-site https://vercel-site [--run]

Without --run it checks version, health, agent setup, storage flags and the event feed.
With --run it also sends the same incident to both agent teams and compares the shape of what comes back.
The wording of the model's answer can differ between runs, so the run check compares the steps and the agents, not the text.
"""
import json
import pathlib
import sys
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
GREEN, RED, RESET = "\033[32m", "\033[31m", "\033[0m"
fails = 0


def get(base, path, timeout=30):
    req = urllib.request.Request(base.rstrip("/") + path, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read()


def status_of(base, path):
    try:
        return get(base, path)[0]
    except urllib.error.HTTPError as exc:
        return exc.code
    except Exception:
        return 0


def getj(base, path):
    status, body = get(base, path)
    return status, json.loads(body)


def report(name, ok, detail=""):
    global fails
    if not ok:
        fails += 1
    print(f"{GREEN + 'SAME   ' if ok else RED + 'DIFFER '}{RESET}{name} {detail}")


def sample_snapshot():
    fleet = json.loads((ROOT / "src" / "ops" / "fleet.json").read_text())["fleet"]["karachi"]
    pool = []
    for t in ("fire", "ambulance", "police"):
        for u in [x for x in fleet if x["type"] == t][:5]:
            pool.append({"id": u["id"], "callsign": u["callsign"], "station": u.get("station"), "type": t, "status": "available",
                         "lat": u["position"]["lat"], "lon": u["position"]["lon"]})
    return {
        "city": "karachi",
        "incident": {"id": "parity-1", "type": "building_fire", "severity": "high", "place": "Saddar, Karachi",
                     "lat": 24.8607, "lon": 67.0099, "description": "Smoke from a three storey building, people on the roof."},
        "planned_needs": {"fire": 2, "ambulance": 1}, "assigned_types": [], "units": pool, "open_incidents": [],
    }


def run_team(base):
    req = urllib.request.Request(base.rstrip("/") + "/api/agent/respond", data=json.dumps(sample_snapshot()).encode(),
                                 headers={"Content-Type": "application/json", "Accept": "text/event-stream"})
    events = []
    with urllib.request.urlopen(req, timeout=180) as r:
        for line in r:
            line = line.decode().strip()
            if line.startswith("data:"):
                try:
                    events.append(json.loads(line[5:]))
                except ValueError:
                    pass
    return events


def shape(events):
    final = next((e for e in reversed(events) if e.get("type") == "final"), {})
    return {
        "types": sorted({e.get("type") for e in events}),
        "agents": sorted({str(e.get("agent")).split(":")[0] for e in events if e.get("agent")}),
        "provider_ok": final.get("provider") not in (None, "fallback"),
        "dispatched": len(final.get("dispatches") or []) > 0,
    }


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 2:
        print(__doc__)
        return 2
    a, b = args
    do_run = "--run" in sys.argv

    sa, va = getj(a, "/api/version")
    sb, vb = getj(b, "/api/version")
    report("same commit", va["sha"] == vb["sha"] and va["sha"] != "unknown", f"({va['host']} {va['sha']} and {vb['host']} {vb['sha']})")

    ha, hb = getj(a, "/api/health")[1], getj(b, "/api/health")[1]
    report("backend health", ha.get("status") == hb.get("status") == "ok")

    ga, gb = getj(a, "/api/agents")[1], getj(b, "/api/agents")[1]
    report("agent setup (model, roles, tools)", ga == gb)

    ra, rb = getj(a, "/api/storage")[1], getj(b, "/api/storage")[1]
    flags = lambda s: (bool(s.get("firestore")), bool(s.get("bigquery")))
    report("storage switches", flags(ra) == flags(rb), f"({flags(ra)} and {flags(rb)})")

    ea, eb = getj(a, "/api/shifts/live/events?since=-1")[1], getj(b, "/api/shifts/live/events?since=-1")[1]
    report("event feed answers with the same shape", set(ea) == set(eb))

    ia, ib = status_of(a, "/"), status_of(b, "/")
    report("console page loads", ia == ib == 200)
    for still in ("karachi_02.jpg", "karachi_26.jpg"):
        try:
            la, lb = len(get(a, f"/demo/karachi/{still}")[1]), len(get(b, f"/demo/karachi/{still}")[1])
            report(f"camera still {still}", la == lb and la > 1000)
        except Exception as exc:
            report(f"camera still {still}", False, str(exc)[:60])

    if do_run:
        print("Running the same incident through both agent teams, this takes up to a minute each.")
        sha, shb = shape(run_team(a)), shape(run_team(b))
        for key in ("types", "agents", "provider_ok", "dispatched"):
            report(f"agent run, {key}", sha[key] == shb[key], f"({sha[key]} and {shb[key]})")

    print()
    print("Both deployments match." if fails == 0 else f"{fails} difference(s) found.")
    return 0 if fails == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
