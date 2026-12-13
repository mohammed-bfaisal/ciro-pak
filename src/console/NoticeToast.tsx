import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useConsoleStore } from './consoleStore';

/** Operator notices pop up where they can be seen, centred above the unit tray, and clear after eight seconds. */
export function NoticeToast() {
  const notice = useConsoleStore((s) => s.notice);
  const setNotice = useConsoleStore((s) => s.setNotice);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(t);
  }, [notice, setNotice]);
  if (!notice) return null;
  return (
    <div role="status" aria-live="polite" className="pointer-events-auto fixed bottom-[104px] left-1/2 z-50 flex max-w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 items-start gap-2 rounded-lg border border-amber-400/50 bg-[#1a1206]/95 px-3 py-2 text-xs text-amber-100 shadow-2xl backdrop-blur">
      <span>{notice}</span>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice" className="rounded p-1 hover:bg-white/10"><X size={12} /></button>
    </div>
  );
}
