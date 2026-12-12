"""Watch mode (spec 7.5, FR-CAM-010, FR-CAM-011).

Samples licensed cameras round robin within a CPU budget. Pauses while a Verify request runs.
A hit becomes a `new_incident` Suggestion. It never creates an incident by itself.
Pure scheduling logic. The analyse and emit callables are injected so it is testable without a model or a clock.
"""
from __future__ import annotations

import asyncio
import itertools
import time
from typing import Any, Awaitable, Callable

DEFAULT_CPU_SHARE = 0.30       # ASSUMPTION from spec 7.5
DEFAULT_FRAME_COST_S = 0.15    # ASSUMPTION, measure with the real detectors
MIN_CONF = 0.5                 # a watch hit is a suggestion, so it needs a clearer signal than a verdict vote
COOLDOWN_S = 120.0             # one suggestion per camera and label per cooldown


def frames_per_second(cpu_share: float = DEFAULT_CPU_SHARE, frame_cost_s: float = DEFAULT_FRAME_COST_S) -> float:
    """0.3 / 0.15 = 2 frames per second in total (spec 7.5)."""
    return max(cpu_share, 0.0) / max(frame_cost_s, 1e-6)


def seconds_per_camera(n_cameras: int, cpu_share: float = DEFAULT_CPU_SHARE, frame_cost_s: float = DEFAULT_FRAME_COST_S) -> float:
    """8 cameras at 2 fps gives one frame per camera every 4 seconds."""
    return n_cameras / frames_per_second(cpu_share, frame_cost_s)


class WatchLoop:
    def __init__(
        self,
        cameras: list[dict],
        analyse: Callable[[dict], Awaitable[dict]],
        emit: Callable[[dict], Awaitable[None]],
        cpu_share: float = DEFAULT_CPU_SHARE,
        frame_cost_s: float = DEFAULT_FRAME_COST_S,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self.cameras = [c for c in cameras if c.get("licence")]   # FR-CAM-001
        self.analyse, self.emit = analyse, emit
        self.interval = 1.0 / frames_per_second(cpu_share, frame_cost_s)
        self.clock, self.sleep = clock, sleep
        self._cycle = itertools.cycle(self.cameras) if self.cameras else None
        self._verifying = 0
        self._last_hit: dict[tuple[str, str], float] = {}
        self._stop = False
        self.errors: dict[str, str] = {}

    # FR-CAM-010 pause while a Verify request runs
    def verify_started(self) -> None: self._verifying += 1
    def verify_finished(self) -> None: self._verifying = max(0, self._verifying - 1)

    @property
    def paused(self) -> bool: return self._verifying > 0

    def stop(self) -> None: self._stop = True

    async def step(self) -> dict | None:
        """Sample one camera. Returns the suggestion emitted, if any."""
        if self.paused or self._cycle is None:
            return None
        cam = next(self._cycle)
        try:
            a = await self.analyse(cam)
        except Exception as exc:                      # FR-CAM-003 one dead camera never stops the loop
            self.errors[cam["id"]] = str(exc)
            return None
        self.errors.pop(cam["id"], None)
        label = a.get("flagged_type", "none")
        conf = float(a.get("confidence", 0.0))
        if label == "none" or conf < MIN_CONF:
            return None
        key = (cam["id"], label)
        now = self.clock()
        if now - self._last_hit.get(key, -1e9) < COOLDOWN_S:
            return None
        self._last_hit[key] = now
        sug = {
            "id": f"watch-{cam['id']}-{label}-{int(now)}",
            "kind": "new_incident",
            "payload": {"camera_id": cam["id"], "label": label, "lat": cam["lat"], "lon": cam["lon"],
                        "annotated_image_b64": a.get("annotated_image_b64")},
            "reason": f"Watch mode saw {label.replace('_', ' ')} on {cam.get('label', cam['id'])} (score {conf:.2f}). Check before dispatching.",
            "confidence": round(min(conf, 1.0), 3),
            "status": "open",
        }
        await self.emit(sug)
        return sug

    async def run(self) -> None:
        while not self._stop:
            await self.step()
            await self.sleep(self.interval)
