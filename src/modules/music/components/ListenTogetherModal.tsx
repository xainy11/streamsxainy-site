import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Users,
  Copy,
  Check,
  Play,
  Pause,
  LogOut,
  Sparkles,
  Crown,
  AlertTriangle,
  Send,
  MessageCircle,
  Link2,
  RefreshCw,
  QrCode,
  Lock,
  Unlock,
  Radio,
  ListMusic,
  Search,
  Plus,
  Trash2,
  SkipForward,
  UserMinus,
  Volume2,
  SlidersHorizontal,
  Loader2,
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  listenTogetherClient,
  isPartyBackendConfigured,
} from '../api/listenTogether';
import { searchInnerTube } from '../api/innertube';
import { useMusicPlayerStore } from '../store/useMusicPlayerStore';
import { useListenTogetherStore } from '../store/useListenTogetherStore';
import type { MusicTrack } from '../types';

interface ListenTogetherModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Prefilled room code from a ?party= deep link */
  joinCode?: string | null;
  onUnlockAudio?: () => void;
  /** Called synchronously on Join/Create tap to unlock mobile browser audio playback */
  onPrepareAudio?: () => void;
}

const REACTION_EMOJIS = ['🔥', '💜', '🎧', '🙌', '✨', '⚡'] as const;

const formatDuration = (secs: number) => {
  if (!secs || isNaN(secs) || secs <= 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

const formatTimeShort = (ts: number) => {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

export const ListenTogetherModal: React.FC<ListenTogetherModalProps> = ({
  isOpen,
  onClose,
  joinCode,
  onUnlockAudio,
  onPrepareAudio,
}) => {
  const activeTab = useListenTogetherStore((s) => s.activeTab);
  const setActiveTab = useListenTogetherStore((s) => s.setActiveTab);
  const activeCode = useListenTogetherStore((s) => s.activeCode);
  const isHost = useListenTogetherStore((s) => s.isHost);
  const memberId = useListenTogetherStore((s) => s.memberId);
  const userName = useListenTogetherStore((s) => s.userName);
  const setUserName = useListenTogetherStore((s) => s.setUserName);
  const connectionStatus = useListenTogetherStore((s) => s.connectionStatus);
  const error = useListenTogetherStore((s) => s.error);
  const setError = useListenTogetherStore((s) => s.setError);
  const hostLeft = useListenTogetherStore((s) => s.hostLeft);
  const members = useListenTogetherStore((s) => s.members);
  const roomSettings = useListenTogetherStore((s) => s.roomSettings);
  const chatMessages = useListenTogetherStore((s) => s.chatMessages);
  const unreadChatCount = useListenTogetherStore((s) => s.unreadChatCount);
  const reactions = useListenTogetherStore((s) => s.reactions);
  const voteSkipTrackId = useListenTogetherStore((s) => s.voteSkipTrackId);
  const voteSkipVoters = useListenTogetherStore((s) => s.voteSkipVoters);
  const queuedByMap = useListenTogetherStore((s) => s.queuedByMap);
  const telemetry = useListenTogetherStore((s) => s.telemetry);
  const autoplayBlocked = useListenTogetherStore((s) => s.autoplayBlocked);
  const lastSession = useListenTogetherStore((s) => s.lastSession);
  const dismissLastSession = useListenTogetherStore((s) => s.dismissLastSession);
  const addLocalChatMessage = useListenTogetherStore((s) => s.addLocalChatMessage);
  const pushReaction = useListenTogetherStore((s) => s.pushReaction);

  const currentTrack = useMusicPlayerStore((s) => s.currentTrack);
  const playbackStatus = useMusicPlayerStore((s) => s.playbackStatus);
  const currentTime = useMusicPlayerStore((s) => s.currentTime);
  const duration = useMusicPlayerStore((s) => s.duration);
  const queue = useMusicPlayerStore((s) => s.queue);
  const queueIndex = useMusicPlayerStore((s) => s.queueIndex);

  const [inputCode, setInputCode] = useState('');
  const [startWithOpenDj, setStartWithOpenDj] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [chatInput, setChatInput] = useState('');

  // Quick search inside Queue tab
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MusicTrack[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [queuedFeedbackId, setQueuedFeedbackId] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Prefill code from URL (?party=...)
  useEffect(() => {
    if (joinCode) {
      setInputCode(joinCode.slice(0, 6).toUpperCase());
    }
  }, [joinCode]);

  // Clear spinning indicator once fresh state arrives
  useEffect(() => {
    if (telemetry.lastSyncAt) {
      setSyncing(false);
    }
  }, [telemetry.lastSyncAt]);

  // Generate QR code whenever QR popover is opened
  useEffect(() => {
    if (!showQr || !activeCode) return;
    const url = `${window.location.origin}/music?party=${activeCode}`;
    QRCode.toDataURL(url, {
      width: 220,
      margin: 2,
      color: { dark: '#ffffff', light: '#141418' },
    })
      .then((dataUrl) => setQrDataUrl(dataUrl))
      .catch(() => setQrDataUrl(null));
  }, [showQr, activeCode]);

  // Scroll chat to latest message when chat tab is active
  useEffect(() => {
    if (isOpen && activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages.length, isOpen, activeTab]);

  if (!isOpen) return null;

  const canControlPlayback = isHost || roomSettings.controlMode === 'everyone';
  const canEditQueue = isHost || roomSettings.allowGuestQueue || roomSettings.controlMode === 'everyone';
  const upNextTracks = queue.slice(queueIndex + 1);
  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;
  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))
      : 0;

  const listenerCount = Math.max(1, members.length);
  const requiredVotes = Math.max(1, Math.ceil(listenerCount / 2));
  const currentVotes =
    currentTrack && voteSkipTrackId === currentTrack.id ? voteSkipVoters.length : 0;
  const hasVotedSkip =
    !!currentTrack && voteSkipTrackId === currentTrack.id && voteSkipVoters.includes(memberId);

  const driftAbs = Math.abs(telemetry.driftMs || 0);
  const syncHealthLabel = isHost
    ? 'Master Clock'
    : telemetry.rttMs === null
      ? 'Syncing clock…'
      : driftAbs <= 180
        ? `In Sync · ${telemetry.rttMs}ms`
        : `Aligning (${telemetry.driftMs > 0 ? '+' : ''}${telemetry.driftMs}ms)`;

  const handleCreateParty = async () => {
    onPrepareAudio?.();
    setIsBusy(true);
    setError(null);
    const res = await listenTogetherClient.createParty(userName.trim() || 'Host', {
      controlMode: startWithOpenDj ? 'everyone' : 'host',
      allowGuestQueue: true,
      isLocked: false,
    });
    if (res.error) setError(res.error);
    setIsBusy(false);
  };

  const handleJoinParty = async (codeOverride?: string) => {
    onPrepareAudio?.();
    const code = (codeOverride ?? inputCode).trim().toUpperCase();
    if (!code) return;
    setIsBusy(true);
    setError(null);
    const res = await listenTogetherClient.joinParty(code, userName.trim() || 'Guest');
    if (res.success) {
      setInputCode('');
    } else {
      setError(res.error || 'Could not join that room.');
    }
    setIsBusy(false);
  };

  const handleCopyCode = () => {
    if (!activeCode) return;
    navigator.clipboard.writeText(activeCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleCopyInviteLink = () => {
    if (!activeCode) return;
    const url = `${window.location.origin}/music?party=${activeCode}`;
    navigator.clipboard.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleSyncNow = () => {
    setSyncing(true);
    listenTogetherClient.runClockSyncBurst(4);
    listenTogetherClient.requestStateSync();
    window.setTimeout(() => setSyncing(false), 3500);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    addLocalChatMessage(text);
    listenTogetherClient.sendChat(text);
    setChatInput('');
  };

  const handleSendReaction = (emoji: string) => {
    pushReaction({
      id: `local-rx-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      emoji,
      memberId: memberId || 'me',
      name: userName || 'You',
      ts: Date.now(),
    });
    listenTogetherClient.sendReaction(emoji);
  };

  const handlePlayPause = () => {
    if (autoplayBlocked && onUnlockAudio) {
      onUnlockAudio();
      return;
    }
    const st = useMusicPlayerStore.getState();
    if (isHost) {
      st.togglePlayPause();
      return;
    }
    if (canControlPlayback) {
      listenTogetherClient.requestRemoteControl(
        st.playbackStatus === 'playing' ? 'pause' : 'play'
      );
    }
  };

  const handleSkipOrVote = () => {
    if (!currentTrack) return;
    if (isHost) {
      useMusicPlayerStore.getState().nextTrack();
      return;
    }
    if (canControlPlayback) {
      listenTogetherClient.requestRemoteControl('next');
      return;
    }
    if (!hasVotedSkip) {
      listenTogetherClient.sendVoteSkip(currentTrack.id);
    }
  };

  const handlePartySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setIsSearching(true);
    try {
      const tracks = await searchInnerTube(q);
      setSearchResults(tracks.slice(0, 8));
    } catch {
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleQueueTrack = (track: MusicTrack, playNext = false) => {
    if (!canEditQueue) return;
    const st = useMusicPlayerStore.getState();
    if (isHost) {
      st.addToQueue(track, playNext);
      useListenTogetherStore
        .getState()
        .setTrackQueuedBy(track.id, userName || 'Host');
    } else {
      listenTogetherClient.sendQueueAdd(track, playNext);
    }
    setQueuedFeedbackId(track.id);
    setTimeout(() => setQueuedFeedbackId(null), 1400);
  };

  const handleRemoveQueuedTrack = (actualQueueIdx: number, trackId: string) => {
    if (!canEditQueue) return;
    if (isHost) {
      useMusicPlayerStore.getState().removeFromQueue(actualQueueIdx);
    } else {
      listenTogetherClient.sendQueueRemove(actualQueueIdx, trackId);
    }
  };

  const handlePlayQueuedTrack = (track: MusicTrack) => {
    if (!canControlPlayback) return;
    const st = useMusicPlayerStore.getState();
    if (isHost) {
      st.playTrack(track, st.queue);
    } else {
      listenTogetherClient.requestRemoteControl('jump', { trackId: track.id });
    }
  };

  const handleLeaveParty = () => {
    listenTogetherClient.leaveParty();
    setShowQr(false);
  };

  const initials = (name: string) =>
    name
      .split(/\s+/)
      .map((w) => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || '?';

  const displayMembers =
    members.length > 0
      ? members
      : [
          {
            id: memberId || 'me',
            name: userName || 'You',
            isHost,
            status: playbackStatus === 'playing' ? ('playing' as const) : ('paused' as const),
          },
        ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in select-none"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg max-h-[92vh] flex flex-col bg-[#111114]/95 backdrop-blur-2xl border border-white/15 rounded-[28px] shadow-[0_32px_90px_rgba(0,0,0,0.88)] overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* Subtle purple atmospheric top highlight */}
        <div
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-48 rounded-full opacity-25 blur-3xl"
          style={{ background: 'rgb(var(--primary-color))' }}
        />

        {/* Header */}
        <div className="relative px-5 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-[rgba(var(--primary-color),0.18)] border border-[rgba(var(--primary-color),0.35)] text-purple-300 flex items-center justify-center shadow-inner">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white tracking-tight">Listen Together</h3>
                {activeCode && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[rgba(var(--primary-color),0.22)] text-purple-200 border border-[rgba(var(--primary-color),0.35)]">
                    {activeCode}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-white/50">
                {activeCode
                  ? `${listenerCount} listening · ${syncHealthLabel}`
                  : 'Real-time synchronized listening'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Listen Together"
            className="w-8 h-8 rounded-full flex items-center justify-center text-white/45 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="relative flex-1 overflow-y-auto overscroll-contain p-5 space-y-4 am-scrollbar">
          {!isPartyBackendConfigured && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-amber-200/85 leading-relaxed">
                Realtime backend keys (<span className="font-mono">VITE_SUPABASE_URL</span> &amp;{' '}
                <span className="font-mono">VITE_SUPABASE_ANON_KEY</span>) are not set on this
                environment yet.
              </p>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/25 text-[11px] text-red-200 flex items-center justify-between gap-2">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-red-300/70 hover:text-red-200 text-xs px-1 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeCode ? (
            /* ============================= ACTIVE ROOM ============================= */
            <div className="space-y-4">
              {/* Autoplay Blocked Prompt */}
              {autoplayBlocked && (
                <button
                  type="button"
                  onClick={onUnlockAudio}
                  className="w-full py-2.5 px-4 rounded-2xl bg-[rgb(var(--primary-color))] hover:brightness-110 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-[rgb(var(--primary-color))]/30 cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Browser held autoplay — Tap to Sync Audio</span>
                </button>
              )}

              {/* Room Invite Card */}
              <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-white/40 uppercase tracking-wider font-semibold">
                        Party Code
                      </span>
                      {roomSettings.isLocked && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25">
                          <Lock className="w-2.5 h-2.5" /> Locked
                        </span>
                      )}
                    </div>
                    <h4 className="text-2xl font-black text-white font-mono tracking-[0.18em] mt-0.5">
                      {activeCode}
                    </h4>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="px-2.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-[11px] font-semibold flex items-center gap-1.5 border border-white/10 transition-colors cursor-pointer"
                      title="Copy party code"
                    >
                      {copied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copied ? 'Copied' : 'Code'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyInviteLink}
                      className="px-2.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-[11px] font-semibold flex items-center gap-1.5 border border-white/10 transition-colors cursor-pointer"
                      title="Copy invite link"
                    >
                      {copiedLink ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5" />
                      )}
                      <span className="hidden sm:inline">{copiedLink ? 'Copied' : 'Link'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowQr((v) => !v)}
                      className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                        showQr
                          ? 'bg-[rgba(var(--primary-color),0.25)] border-[rgba(var(--primary-color),0.45)] text-white'
                          : 'bg-white/[0.08] hover:bg-white/[0.14] border-white/10 text-white/80'
                      }`}
                      title="Show QR code"
                      aria-label="Show invite QR code"
                    >
                      <QrCode className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Scannable QR Share Drawer */}
                {showQr && (
                  <div className="pt-3 border-t border-white/10 flex flex-col items-center gap-2 text-center">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`QR code for party ${activeCode}`}
                        className="w-40 h-40 rounded-2xl border border-white/15 bg-[#141418] p-1"
                      />
                    ) : (
                      <div className="w-40 h-40 rounded-2xl bg-white/5 flex items-center justify-center text-xs text-white/40">
                        Generating QR…
                      </div>
                    )}
                    <p className="text-[11px] text-white/50">
                      Scan on any phone camera to join <span className="font-mono text-white">{activeCode}</span>
                    </p>
                  </div>
                )}

                {/* Sync telemetry bar */}
                <div className="flex items-center justify-between gap-2 pt-1 text-[11px] font-mono">
                  <span className="inline-flex items-center gap-2 text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>
                      {connectionStatus === 'reconnecting'
                        ? 'Reconnecting…'
                        : isHost
                          ? 'Hosting Room'
                          : roomSettings.controlMode === 'everyone'
                            ? 'Open DJ Mode'
                            : 'Synced to Host'}
                    </span>
                  </span>
                  {!isHost && (
                    <button
                      type="button"
                      onClick={handleSyncNow}
                      disabled={syncing}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 text-white/80 text-[10px] font-semibold cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                      <span>{syncing ? 'Syncing…' : 'Resync'}</span>
                    </button>
                  )}
                </div>
              </div>

              {hostLeft && (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200/90">
                  Previous host left — longest-listening member is taking over the clock automatically.
                </div>
              )}

              {/* Compact Now Playing + Reactions */}
              {currentTrack ? (
                <div className="relative p-3.5 rounded-2xl bg-white/[0.05] border border-white/10 space-y-3 overflow-hidden">
                  {/* Live floating reactions inside Now Playing card */}
                  {reactions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {reactions.slice(-5).map((rx) => (
                        <span
                          key={rx.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/50 border border-white/15 text-[10px] text-white/85 animate-fade-in"
                        >
                          <span>{rx.emoji}</span>
                          <span className="opacity-70 max-w-[68px] truncate">{rx.name}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-3">
                    <img
                      src={currentTrack.artwork}
                      alt=""
                      className="w-12 h-12 rounded-xl object-cover shrink-0 border border-white/10"
                    />
                    <div className="min-w-0 flex-1">
                      <h5 className="text-xs font-bold text-white truncate">
                        {currentTrack.title}
                      </h5>
                      <p className="text-[11px] text-white/55 truncate mt-0.5">
                        {currentTrack.artist}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex-1 h-1 rounded-full bg-white/15 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[rgb(var(--primary-color))] transition-[width] duration-200"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-mono text-white/40 tabular-nums">
                          {formatDuration(currentTime)} / {formatDuration(effectiveDuration)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {canControlPlayback && (
                        <button
                          type="button"
                          onClick={handlePlayPause}
                          className="w-8 h-8 rounded-full bg-white text-black hover:bg-white/90 flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                          title={playbackStatus === 'playing' ? 'Pause' : 'Play'}
                        >
                          {playbackStatus === 'playing' ? (
                            <Pause className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleSkipOrVote}
                        disabled={!canControlPlayback && hasVotedSkip}
                        className={`h-8 px-2.5 rounded-full text-[10px] font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
                          canControlPlayback
                            ? 'bg-white/10 hover:bg-white/15 border-white/15 text-white'
                            : hasVotedSkip
                              ? 'bg-[rgba(var(--primary-color),0.22)] border-[rgba(var(--primary-color),0.4)] text-purple-200'
                              : 'bg-white/[0.06] hover:bg-white/12 border-white/10 text-white/80'
                        }`}
                        title={
                          canControlPlayback
                            ? 'Skip to next track'
                            : hasVotedSkip
                              ? 'Voted to skip'
                              : 'Vote to skip track'
                        }
                      >
                        <SkipForward className="w-3 h-3" />
                        {!canControlPlayback && listenerCount > 1 && (
                          <span className="tabular-nums">
                            {currentVotes}/{requiredVotes}
                          </span>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Quick Emoji Reactions Strip */}
                  <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                    <span className="text-[10px] font-mono text-white/35 uppercase tracking-wider">
                      React
                    </span>
                    <div className="flex items-center gap-1">
                      {REACTION_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => handleSendReaction(emoji)}
                          className="w-7 h-7 rounded-full bg-white/[0.04] hover:bg-white/[0.14] active:scale-125 transition-all flex items-center justify-center text-sm cursor-pointer"
                          title={`React with ${emoji}`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] text-center text-xs text-white/45">
                  No song playing yet — pick any track from your library or the Queue tab.
                </div>
              )}

              {/* Apple Segmented Tabs: Room | Queue | Chat */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-white/[0.05] border border-white/[0.08]">
                {(
                  [
                    { id: 'room', label: `Room (${listenerCount})` },
                    { id: 'queue', label: `Queue (${upNextTracks.length})` },
                    { id: 'chat', label: 'Chat', badge: unreadChatCount },
                  ] as const
                ).map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative py-2 px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        selected
                          ? 'bg-white text-black shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {'badge' in tab && tab.badge > 0 && !selected && (
                        <span className="px-1.5 py-0.2 rounded-full bg-[rgb(var(--primary-color))] text-white text-[9px] font-bold">
                          {tab.badge > 9 ? '9+' : tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: ROOM (Listeners + Host Controls) */}
              {activeTab === 'room' && (
                <div className="space-y-4">
                  {/* Listeners */}
                  <div className="space-y-2">
                    <span className="text-[10px] font-mono text-white/40 uppercase tracking-wider font-semibold">
                      Listeners
                    </span>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto am-scrollbar pr-0.5">
                      {displayMembers.map((m) => {
                        const isMe = m.id === memberId || (members.length === 0 && m.id === 'me');
                        return (
                          <div
                            key={m.id}
                            className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.06]"
                          >
                            <div className="relative w-7 h-7 rounded-full bg-gradient-to-br from-purple-500/45 to-zinc-700/60 border border-white/15 flex items-center justify-center text-[10px] font-bold text-white shrink-0">
                              {initials(m.name)}
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#111114] ${
                                  m.status === 'playing' ? 'bg-emerald-400' : 'bg-zinc-500'
                                }`}
                                title={m.status === 'playing' ? 'Playing audio' : 'Paused'}
                              />
                            </div>
                            <div className="min-w-0 flex-1 flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-white/90 truncate">
                                {m.name}
                              </span>
                              {isMe && (
                                <span className="px-1.5 py-0.2 rounded bg-white/10 text-[9px] font-mono text-white/65 shrink-0">
                                  You
                                </span>
                              )}
                            </div>

                            {m.isHost && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/25 text-amber-300 text-[10px] font-semibold shrink-0"
                                title="Room Host"
                              >
                                <Crown className="w-3 h-3" />
                                Host
                              </span>
                            )}

                            {/* Host moderation actions for guests */}
                            {isHost && !isMe && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => listenTogetherClient.transferHost(m.id)}
                                  className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-amber-400/20 text-white/60 hover:text-amber-300 transition-colors cursor-pointer"
                                  title={`Make ${m.name} the host`}
                                >
                                  <Crown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => listenTogetherClient.kickMember(m.id)}
                                  className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-red-500/20 text-white/60 hover:text-red-300 transition-colors cursor-pointer"
                                  title={`Remove ${m.name}`}
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Host Governance Panel */}
                  <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-white/45 uppercase tracking-wider font-semibold">
                        <SlidersHorizontal className="w-3 h-3" />
                        Room Controls
                      </span>
                      {!isHost && (
                        <span className="text-[10px] text-white/35 font-mono">Managed by Host</span>
                      )}
                    </div>

                    <div className="space-y-2">
                      {/* Open DJ Mode */}
                      <button
                        type="button"
                        disabled={!isHost}
                        onClick={() =>
                          listenTogetherClient.updateRoomSettings({
                            controlMode:
                              roomSettings.controlMode === 'everyone' ? 'host' : 'everyone',
                          })
                        }
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left transition-colors ${
                          isHost ? 'cursor-pointer hover:bg-white/[0.06]' : 'cursor-default opacity-75'
                        } ${
                          roomSettings.controlMode === 'everyone'
                            ? 'bg-[rgba(var(--primary-color),0.14)] border-[rgba(var(--primary-color),0.35)]'
                            : 'bg-white/[0.03] border-white/[0.06]'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                            <Radio className="w-3.5 h-3.5 text-purple-300" />
                            Open DJ Mode
                          </p>
                          <p className="text-[10px] text-white/45">
                            Everyone can play, pause, seek &amp; skip tracks
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            roomSettings.controlMode === 'everyone'
                              ? 'bg-[rgb(var(--primary-color))] text-white'
                              : 'bg-white/10 text-white/50'
                          }`}
                        >
                          {roomSettings.controlMode === 'everyone' ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      {/* Collaborative Queue */}
                      <button
                        type="button"
                        disabled={!isHost}
                        onClick={() =>
                          listenTogetherClient.updateRoomSettings({
                            allowGuestQueue: !roomSettings.allowGuestQueue,
                          })
                        }
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left transition-colors ${
                          isHost ? 'cursor-pointer hover:bg-white/[0.06]' : 'cursor-default opacity-75'
                        } ${
                          roomSettings.allowGuestQueue
                            ? 'bg-[rgba(var(--primary-color),0.14)] border-[rgba(var(--primary-color),0.35)]'
                            : 'bg-white/[0.03] border-white/[0.06]'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                            <ListMusic className="w-3.5 h-3.5 text-purple-300" />
                            Collaborative Queue
                          </p>
                          <p className="text-[10px] text-white/45">
                            Guests can search &amp; add tracks to Up Next
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            roomSettings.allowGuestQueue
                              ? 'bg-[rgb(var(--primary-color))] text-white'
                              : 'bg-white/10 text-white/50'
                          }`}
                        >
                          {roomSettings.allowGuestQueue ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      {/* Lock Room */}
                      {isHost && (
                        <button
                          type="button"
                          onClick={() =>
                            listenTogetherClient.updateRoomSettings({
                              isLocked: !roomSettings.isLocked,
                            })
                          }
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer hover:bg-white/[0.06] ${
                            roomSettings.isLocked
                              ? 'bg-amber-500/10 border-amber-500/30'
                              : 'bg-white/[0.03] border-white/[0.06]'
                          }`}
                        >
                          <div>
                            <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                              {roomSettings.isLocked ? (
                                <Lock className="w-3.5 h-3.5 text-amber-300" />
                              ) : (
                                <Unlock className="w-3.5 h-3.5 text-white/55" />
                              )}
                              Lock Room
                            </p>
                            <p className="text-[10px] text-white/45">
                              Prevent new listeners from joining with the code
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              roomSettings.isLocked
                                ? 'bg-amber-500 text-black'
                                : 'bg-white/10 text-white/50'
                            }`}
                          >
                            {roomSettings.isLocked ? 'LOCKED' : 'OPEN'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: QUEUE (Quick Search + Shared Up Next) */}
              {activeTab === 'queue' && (
                <div className="space-y-3">
                  {/* Search & Add to Party Queue */}
                  {canEditQueue ? (
                    <div className="space-y-2">
                      <form onSubmit={handlePartySearch} className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search a song to queue for everyone…"
                            className="w-full bg-white/[0.05] border border-white/10 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder-white/35 focus:outline-none focus:border-[rgb(var(--primary-color))]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={!searchQuery.trim() || isSearching}
                          className="px-3 py-2 rounded-xl bg-[rgb(var(--primary-color))] hover:brightness-110 disabled:opacity-40 text-white text-xs font-bold cursor-pointer shrink-0 flex items-center gap-1.5"
                        >
                          {isSearching ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            'Find'
                          )}
                        </button>
                      </form>

                      {searchResults.length > 0 && (
                        <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-1.5 space-y-1 max-h-44 overflow-y-auto am-scrollbar">
                          {searchResults.map((track) => {
                            const added = queuedFeedbackId === track.id;
                            return (
                              <div
                                key={track.id}
                                className="flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-white/[0.06] transition-colors"
                              >
                                <img
                                  src={track.artwork}
                                  alt=""
                                  className="w-9 h-9 rounded-lg object-cover shrink-0 bg-zinc-900"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-white truncate">
                                    {track.title}
                                  </p>
                                  <p className="text-[10px] text-white/50 truncate">
                                    {track.artist}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleQueueTrack(track, true)}
                                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-[rgb(var(--primary-color))] text-[10px] font-semibold text-white cursor-pointer transition-colors shrink-0 flex items-center gap-1"
                                  title="Play Next"
                                >
                                  {added ? (
                                    <Check className="w-3 h-3 text-emerald-300" />
                                  ) : (
                                    <Plus className="w-3 h-3" />
                                  )}
                                  <span>{added ? 'Queued' : 'Next'}</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[11px] text-white/45 text-center">
                      Collaborative queue is currently turned off by the host.
                    </div>
                  )}

                  {/* Party Up Next List */}
                  <div className="space-y-1.5 max-h-56 overflow-y-auto am-scrollbar pr-0.5">
                    {upNextTracks.length === 0 ? (
                      <div className="py-8 text-center text-xs text-white/40">
                        Up Next is empty — add songs above or play from any album.
                      </div>
                    ) : (
                      upNextTracks.map((track, idx) => {
                        const actualIdx = queueIndex + 1 + idx;
                        const addedBy = queuedByMap[track.id];
                        return (
                          <div
                            key={`${track.id}-${actualIdx}`}
                            className="group flex items-center gap-2.5 p-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.05] transition-colors"
                          >
                            <img
                              src={track.artwork}
                              alt=""
                              className="w-9 h-9 rounded-lg object-cover shrink-0 bg-zinc-900"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-white truncate">
                                {track.title}
                              </p>
                              <p className="text-[10px] text-white/50 truncate">
                                {track.artist}
                                {addedBy ? ` · Queued by ${addedBy}` : ''}
                              </p>
                            </div>
                            <span className="text-[10px] font-mono text-white/35 tabular-nums shrink-0">
                              {formatDuration(track.duration)}
                            </span>
                            {canControlPlayback && (
                              <button
                                type="button"
                                onClick={() => handlePlayQueuedTrack(track)}
                                className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
                                title="Jump to song"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                              </button>
                            )}
                            {canEditQueue && (
                              <button
                                type="button"
                                onClick={() => handleRemoveQueuedTrack(actualIdx, track.id)}
                                className="p-1.5 rounded-lg text-white/45 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                                title="Remove from party queue"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: CHAT */}
              {activeTab === 'chat' && (
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 overflow-hidden">
                  <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/[0.06]">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-white/45 uppercase tracking-wider font-semibold">
                      <MessageCircle className="w-3.5 h-3.5" />
                      Live Room Chat
                    </span>
                    <span className="text-[10px] text-white/35 font-mono">
                      Persists while in room
                    </span>
                  </div>

                  <div className="h-52 overflow-y-auto overscroll-contain px-3.5 py-2.5 space-y-2 am-scrollbar">
                    {chatMessages.length === 0 && (
                      <p className="text-[11px] text-white/35 text-center py-12">
                        Say hello or drop a timestamp — everyone in the room sees chat live.
                      </p>
                    )}
                    {chatMessages.map((m) =>
                      m.kind === 'system' ? (
                        <div key={m.id} className="flex justify-center">
                          <span className="px-2.5 py-0.5 rounded-full bg-white/[0.05] text-[10px] text-white/45">
                            {m.text}
                          </span>
                        </div>
                      ) : (
                        <div key={m.id} className="flex items-baseline justify-between gap-2 text-xs leading-snug">
                          <div className="min-w-0 flex-1">
                            <span
                              className={`font-bold ${
                                m.isHost ? 'text-amber-300' : 'text-purple-300'
                              }`}
                            >
                              {m.name}
                            </span>
                            {m.isHost && (
                              <Crown className="inline w-2.5 h-2.5 text-amber-300 ml-1 -mt-0.5" />
                            )}
                            <span className="text-white/45">: </span>
                            <span className="text-white/85 break-words">{m.text}</span>
                          </div>
                          <span className="text-[9px] font-mono text-white/30 shrink-0 tabular-nums">
                            {formatTimeShort(m.ts)}
                          </span>
                        </div>
                      )
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  <form
                    onSubmit={handleSendChat}
                    className="flex items-center gap-2 px-3 py-2 border-t border-white/[0.06] bg-black/25"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      maxLength={240}
                      placeholder="Message the room…"
                      className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder-white/30 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!chatInput.trim()}
                      className="p-2 rounded-xl bg-[rgb(var(--primary-color))] hover:brightness-110 disabled:opacity-30 text-white transition-all cursor-pointer"
                      aria-label="Send message"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              )}

              {/* Leave Party */}
              <button
                type="button"
                onClick={handleLeaveParty}
                className="w-full py-2.5 rounded-2xl bg-white/[0.07] hover:bg-red-500/15 hover:border-red-500/30 hover:text-red-200 text-white/85 text-xs font-bold border border-white/10 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Leave Party</span>
              </button>
            </div>
          ) : (
            /* ============================= CREATE OR JOIN ============================= */
            <div className="space-y-5">
              {/* Quick Rejoin Last Session Banner */}
              {lastSession && isPartyBackendConfigured && (
                <div className="p-3.5 rounded-2xl bg-[rgba(var(--primary-color),0.12)] border border-[rgba(var(--primary-color),0.32)] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-purple-300 font-semibold">
                      Recent Session
                    </p>
                    <p className="text-xs font-bold text-white truncate">
                      Rejoin room {lastSession.code} as {lastSession.name}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleJoinParty(lastSession.code)}
                      disabled={isBusy}
                      className="px-3 py-1.5 rounded-xl bg-[rgb(var(--primary-color))] hover:brightness-110 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Rejoin
                    </button>
                    <button
                      type="button"
                      onClick={dismissLastSession}
                      className="p-1.5 rounded-lg text-white/40 hover:text-white cursor-pointer"
                      aria-label="Dismiss recent session"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Display Name */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-white/65">
                  Your Listener Name
                </label>
                <input
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  maxLength={32}
                  placeholder="Enter your name…"
                  className="w-full bg-white/[0.04] border border-white/12 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-white/30 focus:outline-none focus:border-[rgb(var(--primary-color))]"
                />
              </div>

              {/* Start New Party Section */}
              <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-white">Room Control Style</p>
                    <p className="text-[10px] text-white/45">
                      {startWithOpenDj
                        ? 'Open DJ — anyone can play, skip & queue'
                        : 'Host Only playback · Guests can still queue songs'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStartWithOpenDj((v) => !v)}
                    className={`whitespace-nowrap shrink-0 px-3 py-1 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                      startWithOpenDj
                        ? 'bg-[rgba(var(--primary-color),0.22)] border-[rgba(var(--primary-color),0.45)] text-purple-200'
                        : 'bg-white/[0.07] border-white/12 text-white/70'
                    }`}
                  >
                    {startWithOpenDj ? 'Open DJ' : 'Host Only'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleCreateParty}
                  disabled={isBusy || !isPartyBackendConfigured}
                  className="w-full py-3 rounded-2xl bg-[rgb(var(--primary-color))] hover:brightness-110 disabled:opacity-40 text-white text-xs font-bold shadow-[0_12px_32px_rgba(147,51,234,0.35)] flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.99]"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{isBusy ? 'Starting room…' : 'Start New Party'}</span>
                </button>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex-1 border-t border-white/10" />
                <span className="text-[10px] font-mono text-white/40 uppercase tracking-wider whitespace-nowrap shrink-0">
                  or join with a code
                </span>
                <div className="flex-1 border-t border-white/10" />
              </div>

              {/* Join Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleJoinParty();
                }}
                className="space-y-3"
              >
                <input
                  type="text"
                  value={inputCode}
                  onChange={(e) => setInputCode(e.target.value.toUpperCase())}
                  placeholder="ABC234"
                  maxLength={6}
                  className="w-full bg-white/[0.04] border border-white/12 rounded-xl px-3 py-3 text-base font-bold text-white placeholder-white/25 focus:outline-none focus:border-[rgb(var(--primary-color))] font-mono tracking-[0.28em] text-center uppercase"
                />
                <button
                  type="submit"
                  disabled={!inputCode.trim() || isBusy || !isPartyBackendConfigured}
                  className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-white text-xs font-bold border border-white/10 transition-colors cursor-pointer"
                >
                  {isBusy ? 'Connecting…' : 'Join Room'}
                </button>
              </form>

              <p className="text-[10px] text-white/35 text-center leading-relaxed">
                Sub-50ms clock sync · Collaborative queue · Democratic vote-skip · QR invite
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
