import { useEffect, useRef, useState } from 'react';
import { Flag, Siren, Video, X } from 'lucide-react';
import { flaggedVehicle, frameAt, nextStreaks, type Timeline } from './cctv';
import { autoDispatch, openCctv, setFlag, stopSim } from './sim';
import { useSimStore } from './simStore';
import { formatEta, formatKm } from './routes';

async function loadTimeline(): Promise<{ tl: Timeline; video: string } | null> {
  for (const name of ['traffic', 'traffic-sim']) {
    try {
      const r = await fetch(`/demo/${name}.json`);
      if (!r.ok) continue;
      const tl = (await r.json()) as Timeline;
      if (Array.isArray(tl.frames) && tl.frames.length > 0) return { tl, video: `/demo/${name}.mp4` };
    } catch {
      // Not there or not JSON. Try the next one.
    }
  }
  return null;
}

/** Floating CCTV card for the speeding flow. Video, detection boxes with speeds, flag, auto dispatch. */
export function CctvPanel() {
  const active = useSimStore((s) => s.active);
  const flag = useSimStore((s) => s.flag);
  const route = useSimStore((s) => s.route);
  const audio = useSimStore((s) => s.audio);
  const reset = useSimStore((s) => s.reset);
  const [src, setSrc] = useState<{ tl: Timeline; video: string } | null>(null);
  const [missing, setMissing] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stage = active?.stage;
  const showVideo = stage === 'cctv' || stage === 'flagged' || stage === 'dispatched' || stage === 'arrived';

  useEffect(() => {
    if (!showVideo || src || missing) return;
    void loadTimeline().then((r) => (r ? setSrc(r) : setMissing(true)));
  }, [showVideo, src, missing]);

  useEffect(() => {
    if (!showVideo || !src) return;
    let raf = 0;
    let streaks: Record<number, number> = {};
    let lastT = -1;
    const { tl } = src;
    // Flag logic runs on a timer so it keeps working when the tab does not get animation frames.
    const watch = setInterval(() => {
      const v = videoRef.current;
      if (!v) return;
      const f = frameAt(tl, v.currentTime);
      if (!f || f.t === lastT) return;
      lastT = f.t;
      streaks = nextStreaks(streaks, f, tl.limit_kmh);
      const hit = flaggedVehicle(streaks, f);
      if (hit && hit.kmh !== null) setFlag({ id: hit.id, label: hit.label, kmh: Math.round(hit.kmh), limit: tl.limit_kmh });
    }, 50);
    const draw = () => {
      const v = videoRef.current;
      const c = canvasRef.current;
      if (v && c) {
        if (c.width !== v.clientWidth || c.height !== v.clientHeight) { c.width = v.clientWidth; c.height = v.clientHeight; }
        const ctx = c.getContext('2d');
        const f = frameAt(tl, v.currentTime);
        if (ctx) {
          ctx.clearRect(0, 0, c.width, c.height);
          const sx = c.width / tl.width;
          const sy = c.height / tl.height;
          const flagged = useSimStore.getState().flag;
          ctx.font = '600 12px sans-serif';
          for (const b of f?.boxes ?? []) {
            const speeding = b.kmh !== null && b.kmh > tl.limit_kmh;
            const isFlag = flagged?.id === b.id;
            const [x, y, w, h] = b.box;
            ctx.lineWidth = isFlag ? 3.5 : 2;
            ctx.strokeStyle = isFlag ? '#ef4444' : speeding ? '#f87171' : '#f59e0b';
            ctx.strokeRect(x * sx, y * sy, w * sx, h * sy);
            const text = `${b.label} #${b.id}  ${b.kmh === null ? '...' : `${Math.round(b.kmh)} km/h`}${isFlag ? '  SPEEDING' : ''}`;
            const tw = ctx.measureText(text).width + 8;
            ctx.fillStyle = isFlag ? '#ef4444' : 'rgba(8,8,8,0.85)';
            ctx.fillRect(x * sx, Math.max(0, y * sy - 18), tw, 17);
            ctx.fillStyle = '#f5f5f5';
            ctx.fillText(text, x * sx + 4, Math.max(12, y * sy - 5));
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); clearInterval(watch); };
  }, [showVideo, src]);

  if (!active) return null;
  const close = () => { stopSim(); reset(); };
  const limit = src?.tl.limit_kmh ?? 80;

  return (
    <section aria-label="Speeding incident" className="absolute bottom-[96px] left-1/2 z-30 w-[min(560px,94vw)] -translate-x-1/2 rounded-xl border border-white/15 bg-[#080808]/95 p-3 shadow-2xl backdrop-blur md:left-[calc(50%-20px)]">
      <div className="mb-2 flex items-center gap-2">
        <Video size={15} className="text-amber-400" />
        <h2 className="text-sm font-semibold text-neutral-100">Speeding report at {active.place}</h2>
        <span className="rounded-full border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-400">Simulated</span>
        <button type="button" onClick={close} aria-label="Close speeding panel" className="ml-auto rounded-md p-1.5 text-neutral-400 hover:bg-white/10"><X size={14} /></button>
      </div>

      {stage === 'call' && <p className="text-xs text-neutral-400">Call in progress{audio !== 'none' ? `, audio is a ${audio}` : ''}. The map will zoom to the location when the caller finishes.</p>}
      {stage === 'located' && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-neutral-300">Camera covers this road. Check it for the vehicle.</p>
          <button type="button" onClick={openCctv} className="flex h-11 items-center gap-2 rounded-md bg-amber-500 px-3 text-xs font-bold text-black hover:bg-amber-400"><Video size={14} />Show CCTV footage</button>
        </div>
      )}

      {showVideo && (
        <>
          {/* Once dispatched the video folds away so the map is clear. */}
          {missing && <p className="rounded-md border border-red-400/40 bg-red-400/10 p-2 text-xs text-red-200">No clip found. Put a clip and its timeline in public/demo (traffic.mp4 and traffic.json).</p>}
          {src && (
            <div className={`relative overflow-hidden rounded-md border border-white/10 bg-black ${stage === 'dispatched' || stage === 'arrived' ? 'hidden' : ''}`}>
              <video ref={videoRef} src={src.video} autoPlay muted loop playsInline className="block w-full" aria-label="CCTV footage with vehicle detections" />
              <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
              <span className="absolute right-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">{src.tl.source === 'simulated' ? 'Simulated footage' : src.tl.label}</span>
            </div>
          )}
          <p className="mt-1 text-[11px] text-neutral-500">Speed limit {limit} km/h. Speeds are estimates from one scale along the road, expect 10 to 25 percent error on real clips.</p>

          {stage === 'cctv' && <p className="mt-2 text-xs text-neutral-300">Watching for vehicles over the limit.</p>}
          {flag && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-400/50 bg-red-500/10 p-2">
              <p className="flex items-center gap-2 text-xs font-semibold text-red-200"><Flag size={14} />Flagged {flag.label} #{flag.id} at {flag.kmh} km/h in a {flag.limit} zone</p>
              {stage === 'flagged' && (
                <button type="button" onClick={() => void autoDispatch()} className="flex h-11 items-center gap-2 rounded-md bg-red-500 px-3 text-xs font-bold text-white hover:bg-red-400"><Siren size={14} />Auto dispatch police</button>
              )}
            </div>
          )}
          {route && (
            <p className="mt-2 text-xs text-neutral-200">
              <span className="font-semibold text-blue-300">{route.callsign}</span> dispatched. Route {formatKm(route.distanceM)}, ETA {formatEta(route.etaS)}, demo plays {route.compress}x faster. Routing by {route.provider === 'estimate' ? 'straight line estimate' : route.provider.toUpperCase()}.
              {stage === 'arrived' && <span className="ml-1 font-semibold text-emerald-300">Vehicle stopped.</span>}
            </p>
          )}
        </>
      )}
    </section>
  );
}
