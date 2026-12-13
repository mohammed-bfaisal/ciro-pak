import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTraceStore } from '../../store/traceStore';
import { colors } from '../../constants/colors';

const CPS = 160; // characters per second for a line that arrives while the drawer is open

/** Types a line out as it arrives. Lines that were already there when the drawer opened show at once. */
function StreamLine({ text, live, color, onTick }: { text: string; live: boolean; color: string; onTick: () => void }) {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [n, setN] = useState(live && !reduce ? 0 : text.length);
  useEffect(() => {
    if (!live || reduce) return;
    let raf = 0; const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(text.length, Math.floor(((now - t0) / 1000) * CPS));
      setN(k); onTick();
      if (k < text.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [text, live, reduce]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span style={{ color, wordBreak: 'break-word' }}>{text.slice(0, n)}{n < text.length && <span className="terminal-cursor" />}</span>;
}

export function TerminalLog() {
  const logs = useTraceStore((s) => s.logs);
  const isRunning = useTraceStore((s) => s.isRunning);
  const scrollRef = useRef<HTMLDivElement>(null);
  const initial = useRef(logs.length);
  const toBottom = () => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs]);

  const getLineColor = (line: string): string => {
    if (line.includes('✓') || line.includes('Complete') || line.includes('success')) return colors.success;
    if (line.includes('✗') || line.includes('FAILED') || line.includes('503') || line.includes('HTTP 5')) return colors.danger;
    if (line.includes('⚠') || line.includes('FLAGGED') || line.includes('RECOVERED') || line.includes('Retry') || line.includes('↻')) return colors.warning;
    if (line.includes('▶') || line.includes('═══')) return colors.amber;
    if (line.includes('▸') || line.includes('↪') || line.includes('Fallback')) return colors.info;
    return colors.textSecondary;
  };

  return (
    <div
      ref={scrollRef}
      className="h-full overflow-y-auto font-mono text-xs leading-relaxed p-4"
      style={{ background: colors.void }}
    >
      {logs.length === 0 ? (
        <div className="flex items-center gap-2" style={{ color: colors.textDim }}>
          <span style={{ color: colors.amber }}>{'>'}</span>
          <span>Awaiting pipeline execution...</span>
          <span className="terminal-cursor" />
        </div>
      ) : (
        <AnimatePresence>
          {logs.map((line, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.15 }}
              className="py-0.5 flex"
            >
              <span style={{ color: colors.amber, marginRight: 8 }}>{'>'}</span>
              <StreamLine text={line} live={i >= initial.current} color={getLineColor(line)} onTick={toBottom} />
            </motion.div>
          ))}
          {isRunning && (
            <div className="py-0.5 flex">
              <span style={{ color: colors.amber, marginRight: 8 }}>{'>'}</span>
              <span className="terminal-cursor" />
            </div>
          )}
        </AnimatePresence>
      )}
    </div>
  );
}
