import React from 'react';
import { Play, Star, Bell } from 'lucide-react';
import { SportsMatch } from '../../types';
import { TeamLogo } from '../TeamLogo';
import { getMatchUniqueId, isLiveMatchStatus, isMatchFinished } from '../../services/sports';

interface MyTeamsStripProps {
  matches: SportsMatch[];
  favorites: string[];
  reminders: string[];
  onPlay: (match: SportsMatch) => void;
  onOpenMatchCenter: (match: SportsMatch) => void;
}

/**
 * Compact pinned strip showing the user's favorited & reminded matches first
 * so live scores and kickoffs are visible immediately above the full schedule.
 */
export const MyTeamsStrip: React.FC<MyTeamsStripProps> = React.memo(({
  matches,
  favorites,
  reminders,
  onPlay,
  onOpenMatchCenter,
}) => {
  const pinnedIds = new Set([...favorites, ...reminders]);
  if (pinnedIds.size === 0) return null;

  const pinnedMatches = matches
    .filter((m) => pinnedIds.has(getMatchUniqueId(m)) && !isMatchFinished(m))
    .slice(0, 8);

  if (pinnedMatches.length === 0) return null;

  return (
    <section aria-label="Pinned matches" className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-main)]">
          <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
          <span>My Matches</span>
          <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">({pinnedMatches.length})</span>
        </div>
      </div>
      <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
        {pinnedMatches.map((m) => {
          const id = getMatchUniqueId(m);
          const live = isLiveMatchStatus(m.status);
          const hasReminder = reminders.includes(id);
          return (
            <div
              key={id}
              onClick={() => onOpenMatchCenter(m)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenMatchCenter(m);
                }
              }}
              className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                live
                  ? 'bg-red-500/10 border-red-500/35 hover:bg-red-500/15'
                  : 'bg-[var(--bg-card)] border-[var(--border-subtle)] hover:border-[rgba(var(--primary-color),0.45)]'
              }`}
            >
              {m.teams?.home?.name && m.teams?.away?.name ? (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-main)]">
                  <TeamLogo name={m.teams.home.name} logo={m.teams.home.logo} className="w-4 h-4 shrink-0" />
                  <span className="truncate max-w-[78px]">{m.teams.home.name}</span>
                  {m.score ? (
                    <span className="font-mono font-bold text-emerald-500 tabular-nums px-1">
                      {m.score.home}-{m.score.away}
                    </span>
                  ) : (
                    <span className="text-[10px] text-[var(--text-muted)]">vs</span>
                  )}
                  <span className="truncate max-w-[78px]">{m.teams.away.name}</span>
                  <TeamLogo name={m.teams.away.name} logo={m.teams.away.logo} className="w-4 h-4 shrink-0" />
                </div>
              ) : (
                <span className="text-xs font-semibold text-[var(--text-main)] truncate max-w-[160px]">
                  {m.title}
                </span>
              )}
              {hasReminder && !live && <Bell className="w-3 h-3 text-amber-500 shrink-0" />}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay(m);
                }}
                aria-label={`Watch ${m.title}`}
                className="w-6 h-6 rounded-md bg-[rgb(var(--primary-color))] text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current ml-0.5" />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
});

MyTeamsStrip.displayName = 'MyTeamsStrip';
