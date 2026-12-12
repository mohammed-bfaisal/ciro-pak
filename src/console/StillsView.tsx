import { useEffect, useRef, useState } from 'react';

interface StillBox { label: string; box: [number, number, number, number]; conf: number }
interface Still { file: string; width: number; height: number; boxes: StillBox[] }
interface StillSet { label: string; credit: string; images: Still[] }

/** Real Karachi camera frames with detector boxes. Separate frames, so counts only and no speeds. */
export function StillsView() {
  const [set, setSet] = useState<StillSet | null>(null);
  const [i, setI] = useState(0);
  const img = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let live = true;
    void fetch('/demo/karachi/detections.json').then((r) => r.json()).then((d: StillSet) => { if (live) setSet(d); }).catch(() => { if (live) setSet(null); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!set) return;
    const h = setInterval(() => setI((n) => (n + 1) % set.images.length), 3000);
    return () => clearInterval(h);
  }, [set]);

  const cur = set?.images[i];
  const draw = () => {
    const im = img.current, c = canvas.current;
    if (!im || !c || !cur) return;
    c.width = im.clientWidth; c.height = im.clientHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const sx = c.width / cur.width, sy = c.height / cur.height;
    ctx.font = '600 11px sans-serif';
    for (const b of cur.boxes) {
      const [x, y, w, h] = b.box;
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2;
      ctx.strokeRect(x * sx, y * sy, w * sx, h * sy);
      const t = `${b.label} ${Math.round(b.conf * 100)}%`;
      ctx.fillStyle = 'rgba(8,8,8,0.85)';
      ctx.fillRect(x * sx, Math.max(0, y * sy - 15), ctx.measureText(t).width + 6, 14);
      ctx.fillStyle = '#f5f5f5';
      ctx.fillText(t, x * sx + 3, Math.max(11, y * sy - 4));
    }
  };
  useEffect(draw);

  if (!set || !cur) return <p className="rounded-md border border-red-400/40 bg-red-400/10 p-2 text-xs text-red-200">Karachi frames are not in public/demo/karachi.</p>;
  const counts = cur.boxes.reduce<Record<string, number>>((m, b) => ({ ...m, [b.label]: (m[b.label] ?? 0) + 1 }), {});
  return (
    <div>
      <div className="relative overflow-hidden rounded-md border border-white/10 bg-black">
        <img ref={img} src={`/demo/karachi/${cur.file}`} alt="Karachi traffic camera frame with detected vehicles" className="block w-full" onLoad={draw} />
        <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" />
        <span className="absolute right-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">Real Karachi camera</span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-neutral-400">
        <span>Frame {i + 1} of {set.images.length}. {cur.boxes.length} vehicles found{cur.boxes.length ? ` (${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')})` : ''}.</span>
        <span className="flex gap-1">
          <button type="button" onClick={() => setI((n) => (n + set.images.length - 1) % set.images.length)} className="min-h-11 rounded-md bg-[#1a1a1a] px-3 text-neutral-200 hover:bg-[#222]" aria-label="Previous frame">Prev</button>
          <button type="button" onClick={() => setI((n) => (n + 1) % set.images.length)} className="min-h-11 rounded-md bg-[#1a1a1a] px-3 text-neutral-200 hover:bg-[#222]" aria-label="Next frame">Next</button>
        </span>
      </div>
      <p className="mt-1 text-[11px] text-neutral-500">Frames by {set.credit} (CC BY 4.0). These are separate frames, so no speeds. The detector does not know rickshaws and misses small bikes.</p>
    </div>
  );
}
