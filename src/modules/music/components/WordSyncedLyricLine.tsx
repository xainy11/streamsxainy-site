import React from 'react';
import { SyncedLyricLine } from '../types';

interface WordSyncedLyricLineProps {
  line: SyncedLyricLine;
  currentTime: number;
  isActive: boolean;
  isPast?: boolean;
  /** Accent color for filled text when active (default: crisp Apple Music white) */
  activeColor?: string;
}

/**
 * Renders a lyric line with smooth syllable/word-by-word liquid fill timing
 * matching Better Lyrics / Apple Music TTML karaoke playback.
 * Joins syllables cleanly when `word.spaceAfter === false` (e.g. "e" + "nough").
 */
export const WordSyncedLyricLine: React.FC<WordSyncedLyricLineProps> = ({
  line,
  currentTime,
  isActive,
  isPast = false,
  activeColor = '#ffffff',
}) => {
  const words = line.words;
  if (!words || words.length === 0) {
    return <>{line.text}</>;
  }

  return (
    <span className="inline">
      {words.map((word, idx) => {
        const needsSpace = idx < words.length - 1 && word.spaceAfter !== false;
        const duration = Math.max(word.end - word.start, 0.05);
        const progress = isPast
          ? 1
          : !isActive
            ? 0
            : currentTime <= word.start
              ? 0
              : currentTime >= word.end
                ? 1
                : (currentTime - word.start) / duration;

        const pct = Math.round(progress * 1000) / 10;
        const isSinging = isActive && progress > 0 && progress < 1;

        if (!isActive) {
          return (
            <React.Fragment key={`${word.start}-${idx}`}>
              <span>{word.text}</span>
              {needsSpace ? ' ' : null}
            </React.Fragment>
          );
        }

        const fillStyle: React.CSSProperties =
          progress >= 1
            ? {
                color: activeColor,
                transition: 'transform 160ms ease-out',
              }
            : progress <= 0
              ? {
                  color: 'rgba(255, 255, 255, 0.32)',
                  transition: 'transform 160ms ease-out',
                }
              : {
                  backgroundImage: `linear-gradient(90deg, ${activeColor} 0%, ${activeColor} ${pct}%, rgba(255,255,255,0.32) ${Math.min(pct + 6, 100)}%, rgba(255,255,255,0.32) 100%)`,
                  WebkitBackgroundClip: 'text',
                  backgroundClip: 'text',
                  color: 'transparent',
                  transform: 'translateY(-1px)',
                  transition: 'transform 140ms ease-out',
                };

        return (
          <React.Fragment key={`${word.start}-${idx}`}>
            <span
              className={`inline-block align-baseline will-change-transform ${
                isSinging ? 'drop-shadow-[0_2px_10px_rgba(255,255,255,0.28)]' : ''
              }`}
              style={fillStyle}
            >
              {word.text}
            </span>
            {needsSpace ? ' ' : null}
          </React.Fragment>
        );
      })}
    </span>
  );
};
