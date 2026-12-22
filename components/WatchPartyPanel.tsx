import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Users, X, Copy, Check, Send, Play, Pause, LogOut, Link2 } from 'lucide-react';
import {
  buildWatchPartyInviteUrl,
  generatePartyCode,
  isValidPartyCode,
  isWatchPartyRealtimeAvailable,
  joinWatchPartySession,
  normalizePartyCode,
  parseWatchPartyFromSearch,
  type WatchPartyChatPayload,
  type WatchPartyPresenceMember,
  type WatchPartyReactionPayload,
  type WatchPartySession,
  type WatchPartySyncPayload,
} from '../services/watchParty';

interface WatchPartyPanelProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  isLive?: boolean;
  getCurrentTimeSec?: () => number;
  onRemoteSync?: (payload: WatchPartySyncPayload) => void;
  onActiveChange?: (active: boolean, memberCount: number) => void;
}

const REACTIONS = ['🔥', '😂', '😮', '👏', '⚽', '❤️', '🍿'];

export const WatchPartyPanel: React.FC<WatchPartyPanelProps> = ({
  isOpen,
  onClose,
  title,
  isLive = false,
  getCurrentTimeSec,
  onRemoteSync,
  onActiveChange,
}) => {
  const location = useLocation();
  const realtimeAvailable = isWatchPartyRealtimeAvailable();
  const [joinInput, setJoinInput] = useState('');
  const [displayName, setDisplayName] = useState(() => {
    try {
      return localStorage.getItem('xainy_party_name') || 'Viewer';
    } catch {
      return 'Viewer';
    }
  });
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'link-only' | 'error'>('idle');
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [members, setMembers] = useState<WatchPartyPresenceMember[]>([]);
  const [messages, setMessages] = useState<WatchPartyChatPayload[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [floatingReactions, setFloatingReactions] = useState<WatchPartyReactionPayload[]>([]);
  const [copied, setCopied] = useState(false);
  const [lastSyncNote, setLastSyncNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sessionRef = useRef<WatchPartySession | null>(null);
  const onRemoteSyncRef = useRef(onRemoteSync);
  onRemoteSyncRef.current = onRemoteSync;

  useEffect(() => {
    onActiveChange?.(Boolean(activeCode), members.length);
  }, [activeCode, members.length, onActiveChange]);

  const leaveParty = () => {
    sessionRef.current?.leave();
    sessionRef.current = null;
    setActiveCode(null);
    setStatus('idle');
    setMembers([]);
    setMessages([]);
    setLastSyncNote(null);
    setErrorMsg(null);
  };

  const connectToParty = async (codeRaw: string) => {
    const code = normalizePartyCode(codeRaw);
    if (!isValidPartyCode(code)) {
      setErrorMsg('Enter a valid 4–12 character room code.');
      return;
    }
    setErrorMsg(null);
    sessionRef.current?.leave();
    setActiveCode(code);
    try {
      localStorage.setItem('xainy_party_name', displayName.trim().slice(0, 24) || 'Viewer');
    } catch {}

    const session = await joinWatchPartySession(code, displayName, {
      onStatus: (next) => setStatus(next),
      onMembers: (list) => setMembers(list),
      onSync: (payload) => {
        setLastSyncNote(
          payload.action === 'pause'
            ? `Paused at ${formatSec(payload.timeSec)}`
            : `Synced to ${formatSec(payload.timeSec)}`
        );
        onRemoteSyncRef.current?.(payload);
      },
      onReaction: (payload) => {
        setFloatingReactions((prev) => [...prev.slice(-7), payload]);
        window.setTimeout(() => {
          setFloatingReactions((prev) => prev.filter((r) => r.id !== payload.id));
        }, 2200);
      },
      onChat: (payload) => {
        setMessages((prev) => (prev.some((m) => m.id === payload.id) ? prev : [...prev.slice(-59), payload]));
      },
    });
    sessionRef.current = session;
  };

  // Auto-join when opened via ?party=CODE link
  useEffect(() => {
    const { code } = parseWatchPartyFromSearch(location.search);
    if (code && !sessionRef.current && !activeCode) {
      setJoinInput(code);
      void connectToParty(code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  useEffect(() => {
    return () => {
      sessionRef.current?.leave();
      sessionRef.current = null;
    };
  }, []);

  const handleCopyInvite = async () => {
    if (!activeCode) return;
    const t = !isLive && getCurrentTimeSec ? getCurrentTimeSec() : undefined;
    const link = buildWatchPartyInviteUrl(window.location.href, activeCode, t);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg('Could not copy link. Copy the room code manually.');
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    sessionRef.current?.sendChat(chatInput);
    setChatInput('');
  };

  if (!isOpen) return null;

  return (
    <aside
      aria-label="Watch Party"
      className="fixed right-3 top-16 bottom-4 w-[min(92vw,340px)] z-50 flex flex-col rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="w-4 h-4 text-[rgb(var(--primary-color))] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--text-main)] leading-tight">Watch Party</h2>
            <p className="text-[11px] text-[var(--text-muted)] truncate">{title}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Watch Party"
          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Floating Reactions Strip */}
      {floatingReactions.length > 0 && (
        <div className="px-4 py-1.5 bg-[var(--bg-main)]/60 border-b border-[var(--border-subtle)] flex items-center gap-1.5 overflow-hidden">
          {floatingReactions.map((r) => (
            <span key={r.id} className="text-base leading-none transition-transform">
              {r.emoji}
            </span>
          ))}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4">
        {!activeCode ? (
          <>
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[var(--text-muted)]" htmlFor="wp-display-name">
                Display name
              </label>
              <input
                id="wp-display-name"
                type="text"
                maxLength={24}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Viewer"
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-main)] focus:outline-none focus:border-[rgb(var(--primary-color))]"
              />
            </div>

            <button
              type="button"
              onClick={() => void connectToParty(generatePartyCode(6))}
              className="w-full py-2.5 rounded-lg bg-[var(--text-main)] text-[var(--bg-main)] text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              Create Party Room
            </button>

            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <div className="h-px flex-1 bg-[var(--border-subtle)]" />
              <span>or join</span>
              <div className="h-px flex-1 bg-[var(--border-subtle)]" />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void connectToParty(joinInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                placeholder="ROOM CODE"
                maxLength={12}
                className="flex-1 px-3 py-2 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm font-mono uppercase text-[var(--text-main)] focus:outline-none focus:border-[rgb(var(--primary-color))]"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[rgb(var(--primary-color))] text-white text-sm font-semibold hover:brightness-110 transition-all cursor-pointer"
              >
                Join
              </button>
            </form>

            {!realtimeAvailable && (
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed border border-[var(--border-subtle)] rounded-lg p-2.5 bg-[var(--bg-main)]/50">
                <Link2 className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                Live room sync is not configured in this environment. You can still generate shareable room links with timestamps.
              </p>
            )}

            {errorMsg && <p className="text-xs text-red-500">{errorMsg}</p>}
          </>
        ) : (
          <>
            {/* Active room card */}
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-main)] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Room Code
                  </span>
                  <div className="text-base font-mono font-bold text-[var(--text-main)] tracking-wider">
                    {activeCode}
                  </div>
                </div>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                    status === 'connected'
                      ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25'
                      : status === 'link-only'
                        ? 'bg-amber-500/10 text-amber-500 border-amber-500/25'
                        : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                  }`}
                >
                  {status === 'connected'
                    ? `${members.length || 1} watching`
                    : status === 'link-only'
                      ? 'Link-only'
                      : status === 'connecting'
                        ? 'Connecting'
                        : 'Offline'}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyInvite()}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[var(--text-main)] text-[var(--bg-main)] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied Link' : 'Copy Invite Link'}
                </button>
                <button
                  type="button"
                  onClick={leaveParty}
                  aria-label="Leave party"
                  className="px-2.5 py-2 rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-red-500 hover:border-red-500/30 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {status === 'connected' && !isLive && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">Playback sync</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => sessionRef.current?.sendSync('play', getCurrentTimeSec?.() ?? 0)}
                    className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-main)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Play className="w-3 h-3" /> Sync Play
                  </button>
                  <button
                    type="button"
                    onClick={() => sessionRef.current?.sendSync('pause', getCurrentTimeSec?.() ?? 0)}
                    className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-main)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Pause className="w-3 h-3" /> Sync Pause
                  </button>
                </div>
                {lastSyncNote && <p className="text-[11px] text-[var(--text-muted)]">{lastSyncNote}</p>}
              </div>
            )}

            {status === 'connected' && (
              <>
                <div className="flex items-center justify-between gap-1">
                  {REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => sessionRef.current?.sendReaction(emoji)}
                      className="flex-1 py-1.5 rounded-lg bg-[var(--bg-main)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-base cursor-pointer transition-colors"
                      aria-label={`React ${emoji}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>

                <div className="flex-1 min-h-[120px] flex flex-col gap-2">
                  <div className="text-[11px] font-semibold text-[var(--text-muted)]">Room chat</div>
                  <div className="flex-1 overflow-y-auto space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-main)] p-2.5 max-h-60">
                    {messages.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)] text-center py-6">
                        No messages yet. Say hi!
                      </p>
                    ) : (
                      messages.map((m) => (
                        <div key={m.id} className="text-xs leading-snug">
                          <span className="font-semibold text-[var(--text-main)] mr-1.5">{m.name}</span>
                          <span className="text-[var(--text-muted)] break-words">{m.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}

            {status === 'link-only' && (
              <p className="text-xs text-[var(--text-muted)] leading-relaxed border border-[var(--border-subtle)] rounded-lg p-3 bg-[var(--bg-main)]/50">
                Share the invite link above so friends open this exact stream{!isLive ? ' at the same timestamp' : ''}. Live chat and play/pause sync activate automatically when Realtime is configured.
              </p>
            )}

            {errorMsg && <p className="text-xs text-red-500">{errorMsg}</p>}
          </>
        )}
      </div>

      {/* Chat input footer */}
      {activeCode && status === 'connected' && (
        <form onSubmit={handleSendChat} className="p-3 border-t border-[var(--border-subtle)] flex gap-2">
          <input
            type="text"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            maxLength={240}
            placeholder="Send a message..."
            className="flex-1 px-3 py-2 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-main)] focus:outline-none focus:border-[rgb(var(--primary-color))]"
          />
          <button
            type="submit"
            aria-label="Send message"
            className="px-3 py-2 rounded-lg bg-[rgb(var(--primary-color))] text-white hover:brightness-110 transition-all cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      )}
    </aside>
  );
};

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${m}:${String(r).padStart(2, '0')}`;
}
