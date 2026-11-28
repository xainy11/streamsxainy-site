import React from 'react';
import { Users, MessageCircle, Volume2, Radio, SkipForward } from 'lucide-react';
import { useListenTogetherStore } from '../store/useListenTogetherStore';
import { listenTogetherClient } from '../api/listenTogether';
import { useMusicPlayerStore } from '../store/useMusicPlayerStore';

const QUICK_REACTIONS = ['🔥', '💜', '🎧', '✨'] as const;

interface LivePartyHudProps {
  onUnlockAudio: () => void;
}

export const LivePartyHud: React.FC<LivePartyHudProps> = ({ onUnlockAudio }) => {
  const activeCode = useListenTogetherStore((s) => s.activeCode);
  const isHost = useListenTogetherStore((s) => s.isHost);
  const memberId = useListenTogetherStore((s) => s.memberId);
  const members = useListenTogetherStore((s) => s.members);
  const unreadChatCount = useListenTogetherStore((s) => s.unreadChatCount);
  const reactions = useListenTogetherStore((s) => s.reactions);
  const telemetry = useListenTogetherStore((s) => s.telemetry);
  const autoplayBlocked = useListenTogetherStore((s) => s.autoplayBlocked);
  const voteSkipTrackId = useListenTogetherStore((s) => s.voteSkipTrackId);
  const voteSkipVoters = useListenTogetherStore((s) => s.voteSkipVoters);
  const roomSettings = useListenTogetherStore((s) => s.roomSettings);
  const openModal = useListenTogetherStore((s) => s.openModal);
  const setActiveTab = useListenTogetherStore((s) => s.setActiveTab);

  const currentTrack = useMusicPlayerStore((s) => s.currentTrack);

  if (!activeCode) return null;

  const listenerCount = Math.max(1, members.length);
  const requiredVotes = Math.max(1, Math.ceil(listenerCount / 2));
  const currentVotes =
    currentTrack && voteSkipTrackId === currentTrack.id ? voteSkipVoters.length : 0;
  const hasVotedSkip =
    !!currentTrack &&
    voteSkipTrackId === currentTrack.id &&
    voteSkipVoters.includes(memberId);

  const handleOpenRoom = (tab: 'room' | 'chat' = 'room') => {
    setActiveTab(tab);
    openModal();
  };

  const handleVoteSkip = () => {
    if (!currentTrack || hasVotedSkip) return;
    listenTogetherClient.sendVoteSkip(currentTrack.id);
  };

  return (
    <div
      className={`fixed left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-1.5rem)] transition-all duration-200 ${
        currentTrack
          ? 'bottom-[calc(9.45rem+env(safe-area-inset-bottom))] lg:bottom-[88px]'
          : 'bottom-[calc(5.1rem+env(safe-area-inset-bottom))] lg:bottom-6'
      }`}
      style={{ fontFamily: 'var(--bitchord-font)' }}
    >
      {/* Floating live reaction bursts */}
      {reactions.length > 0 && (
        <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 flex items-center gap-2">
          {reactions.slice(-5).map((rx) => (
            <div
              key={rx.id}
              className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/75 backdrop-blur-xl border border-white/15 shadow-lg animate-bounce text-xs"
            >
              <span className="text-sm">{rx.emoji}</span>
              <span className="text-[10px] font-medium text-white/80 max-w-[70px] truncate">
                {rx.name}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 rounded-full bg-[#121216]/85 backdrop-blur-2xl border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.08)]">
        {/* Room summary trigger */}
        <button
          type="button"
          onClick={() => handleOpenRoom('room')}
          className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full hover:bg-white/10 transition-colors cursor-pointer"
          title="Open Listen Together room"
        >
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[rgb(var(--primary-color))] opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-[rgb(var(--primary-color))]" />
          </span>
          <span className="text-[11px] font-mono font-bold tracking-wider text-white">
            {activeCode}
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-white/60">
            <Users className="w-3 h-3 text-white/45" />
            {listenerCount}
          </span>
          {!isHost && telemetry.rttMs !== null && (
            <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-mono text-emerald-400/90">
              <Radio className="w-2.5 h-2.5" />
              {telemetry.rttMs}ms
            </span>
          )}
          {roomSettings.controlMode === 'everyone' && (
            <span className="hidden md:inline-block text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[rgba(var(--primary-color),0.22)] text-purple-200 border border-[rgba(var(--primary-color),0.35)]">
              Open DJ
            </span>
          )}
        </button>

        {/* Browser autoplay unlock prompt (critical on guest join) */}
        {autoplayBlocked && (
          <button
            type="button"
            onClick={onUnlockAudio}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[rgb(var(--primary-color))] hover:brightness-110 text-white text-[11px] font-bold shadow-lg shadow-[rgb(var(--primary-color))]/30 animate-pulse cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Tap to Sync Audio</span>
          </button>
        )}

        {/* Quick reactions */}
        <div className="hidden sm:flex items-center gap-0.5 border-l border-white/10 pl-1.5">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => listenTogetherClient.sendReaction(emoji)}
              className="w-6 h-6 rounded-full hover:bg-white/10 active:scale-125 transition-transform flex items-center justify-center text-xs cursor-pointer"
              title={`Send ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>

        {/* Guest quick vote skip */}
        {!isHost && currentTrack && listenerCount > 1 && (
          <button
            type="button"
            onClick={handleVoteSkip}
            disabled={hasVotedSkip}
            className={`flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold border transition-colors cursor-pointer ${
              hasVotedSkip
                ? 'bg-[rgba(var(--primary-color),0.2)] border-[rgba(var(--primary-color),0.4)] text-purple-200'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/75 hover:text-white'
            }`}
            title="Vote to skip current track"
          >
            <SkipForward className="w-3 h-3" />
            <span className="tabular-nums">
              {currentVotes}/{requiredVotes}
            </span>
          </button>
        )}

        {/* Chat shortcut with unread count */}
        <button
          type="button"
          onClick={() => handleOpenRoom('chat')}
          className="relative flex items-center gap-1 px-2 py-1 rounded-full bg-white/5 hover:bg-white/12 text-white/75 hover:text-white transition-colors cursor-pointer"
          title="Open party chat"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          {unreadChatCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-[rgb(var(--primary-color))] text-white text-[9px] font-bold leading-tight tabular-nums">
              {unreadChatCount > 9 ? '9+' : unreadChatCount}
            </span>
          )}
        </button>
      </div>
    </div>
  );
};
