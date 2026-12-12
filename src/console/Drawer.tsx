import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

/** Right-hand drawer over the console. Escape and the scrim close it. */
export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-[560px] flex-col border-l border-white/10 bg-[#080808] shadow-2xl">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 px-3">
          <h2 className="text-sm font-semibold text-neutral-100">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close drawer" className="rounded-md p-2 text-neutral-300 hover:bg-white/10"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400" tabIndex={0}>{children}</div>
      </div>
    </div>
  );
}
