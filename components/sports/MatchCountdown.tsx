import React, { useMemo } from 'react';
import { Timer } from 'lucide-react';
import { formatMatchCountdown } from '../../services/clockSync';

/**
 * Isolated match kickoff countdown pill extracted from Sports.tsx
 * so clock updates stay minimal and easy to maintain.
 */
export const MatchCountdown = React.memo(({ date, now }: { date: number; now: number }) => {
  const countdown = useMemo(() => formatMatchCountdown(date, now), [date, now]);

  if (!countdown.isUpcoming) {
    return (
      <span className="flex items-center gap-1.5 text-[11px] font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400 bg-amber-500/12 px-2.5 py-1 rounded-lg border border-amber-500/25 whitespace-nowrap">
        <Timer className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" /> Starting Soon
      </span>
    );
  }

  return (
    <span className="flex items-center gap-1.5 text-[11px] font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400 bg-amber-500/12 px-2.5 py-1 rounded-lg border border-amber-500/25 whitespace-nowrap">
      <Timer className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" /> {countdown.shortLabel}
    </span>
  );
});

MatchCountdown.displayName = 'MatchCountdown';
