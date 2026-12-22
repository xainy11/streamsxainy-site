import React, { useEffect, useState } from 'react';
import { Info, CheckCircle2, RefreshCw } from 'lucide-react';
import { subscribePlaybackNotice, type PlaybackNotice } from '../services/playbackNotice';

/**
 * Subtle, non-intrusive playback failover toast rendered once at the app root.
 * Appears only when a video/audio source transparently switches to a backup.
 */
export const PlaybackToast: React.FC = () => {
  const [notice, setNotice] = useState<PlaybackNotice | null>(null);

  useEffect(() => {
    let timer: number | null = null;
    const unsub = subscribePlaybackNotice((next) => {
      setNotice(next);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setNotice((cur) => (cur?.id === next.id ? null : cur));
      }, next.durationMs ?? 3000);
    });
    return () => {
      unsub();
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!notice) return null;

  const Icon =
    notice.tone === 'success'
      ? CheckCircle2
      : notice.tone === 'warning'
        ? RefreshCw
        : Info;

  const accent =
    notice.tone === 'success'
      ? 'text-emerald-400'
      : notice.tone === 'warning'
        ? 'text-amber-400'
        : 'text-sky-400';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 z-[95] pointer-events-none max-w-[min(340px,calc(100vw-2rem))] animate-fade-in"
    >
      <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#1a1a1f]/95 border border-white/12 text-white shadow-[0_12px_32px_rgba(0,0,0,0.45)] text-xs font-medium">
        <Icon className={`w-4 h-4 shrink-0 ${accent}`} />
        <span className="truncate">{notice.message}</span>
      </div>
    </div>
  );
};
