import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  PartyMember,
  PartyState,
  MusicTrack,
  PartyRoomSettings,
} from '../types';
import { getSupabaseClient, isAppCacheConfigured } from '../../../lib/appCache';

/**
 * Listen Together — real-time synchronized listening over Supabase Realtime.
 *
 * Channel per party (`lt-party-{code}`) carries:
 *  - presence  → active listeners, roles, playback health
 *  - broadcast → monotonic-sequenced playback state, transport controls,
 *                multi-ping NTP clock sync, collaborative queue edits,
 *                democratic vote-skip, host transfer/moderation, chat & reactions
 *
 * Host acts as the authoritative clock & state owner for the party room.
 * In Open DJ mode (`settings.controlMode === 'everyone'`) or Collaborative Queue
 * mode (`settings.allowGuestQueue === true`), guests submit validated action
 * requests to the host, who applies and broadcasts them atomically.
 */

export const isPartyBackendConfigured = isAppCacheConfigured;

export const DEFAULT_ROOM_SETTINGS: PartyRoomSettings = {
  controlMode: 'host',
  allowGuestQueue: true,
  isLocked: false,
};

export type PartyEventType =
  | 'welcome'
  | 'connecting'
  | 'state'
  | 'control'
  | 'members'
  | 'telemetry'
  | 'error'
  | 'bye'
  | 'host_left'
  | 'promoted'
  | 'member_joined'
  | 'state_request'
  | 'chat'
  | 'reaction'
  | 'room_settings'
  | 'remote_control'
  | 'queue_add'
  | 'queue_remove'
  | 'vote_skip'
  | 'kicked'
  | 'room_locked';

export type PartyEventListener = (type: PartyEventType, payload: any) => void;

export interface RemotePlaybackState {
  track: MusicTrack | null;
  queue: MusicTrack[];
  queueIndex: number;
  positionMs: number;
  anchorMs: number;
  isPlaying: boolean;
  seq?: number;
  epoch?: number;
  hostId?: string;
  settings?: PartyRoomSettings;
  voteSkip?: { trackId: string; voterIds: string[] };
  queuedByMap?: Record<string, string>;
  /** If set, only this member should apply the message */
  to?: string;
}

export type RemoteControlAction = 'play' | 'pause' | 'seek' | 'next' | 'prev' | 'jump';

export interface RemoteControl {
  action: 'play' | 'pause' | 'seek';
  positionMs?: number;
  anchorMs?: number;
  seq?: number;
  epoch?: number;
  to?: string;
}

export interface ClockSample {
  rttMs: number;
  offsetMs: number;
  receivedAt: number;
}

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no ambiguous chars (I/L/O/0/1)

export function isValidPartyCode(raw: string): boolean {
  return /^[A-Z0-9]{6}$/.test(raw.trim().toUpperCase());
}

export const makePartyCode = (): string => {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
};

/**
 * Computes playhead extrapolation in milliseconds from an anchor timestamp.
 */
export function computePlayheadPositionMs(
  positionMs: number,
  anchorMs: number,
  isPlaying: boolean,
  hostNowMs: number
): number {
  if (!isPlaying || anchorMs <= 0) return Math.max(0, positionMs);
  return Math.max(0, positionMs + Math.max(0, hostNowMs - anchorMs));
}

/**
 * Selects the lowest-RTT sample (lowest asymmetric network jitter) from recent
 * clock samples and blends smoothly with the previous offset to prevent sudden jumps.
 */
export function pickBestClockSample(
  samples: ClockSample[],
  previousOffsetMs: number,
  hasExistingSync: boolean
): { offsetMs: number; bestRttMs: number } | null {
  const valid = samples.filter(
    (s) => Number.isFinite(s.rttMs) && s.rttMs >= 0 && s.rttMs < 15_000 && Math.abs(s.offsetMs) < 86_400_000
  );
  if (valid.length === 0) return null;

  const sortedByRtt = [...valid].sort((a, b) => a.rttMs - b.rttMs);
  const best = sortedByRtt[0];

  if (!hasExistingSync || Math.abs(best.offsetMs - previousOffsetMs) > 2500) {
    return { offsetMs: Math.round(best.offsetMs), bestRttMs: Math.round(best.rttMs) };
  }

  // Smooth updates on established connections to avoid micro-oscillations
  const alpha = best.rttMs <= 80 ? 0.45 : 0.25;
  return {
    offsetMs: Math.round(previousOffsetMs * (1 - alpha) + best.offsetMs * alpha),
    bestRttMs: Math.round(best.rttMs),
  };
}

export const HOST_PROMOTION_GRACE_MS = 6000;
export const HOST_LEFT_PROMOTION_DELAY_MS = 1200;

/**
 * Strips bulky/non-portable local fields so Supabase broadcast payloads stay tiny
 * and reliable on mobile networks.
 */
export function compactTrackForParty(track: MusicTrack): MusicTrack {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    ...(track.artistId ? { artistId: track.artistId } : {}),
    album: track.album || '',
    ...(track.albumId ? { albumId: track.albumId } : {}),
    artwork: track.artwork,
    duration: track.duration || 0,
    ...(track.youtubeId ? { youtubeId: track.youtubeId } : {}),
    ...(track.source ? { source: track.source } : {}),
    ...(track.soundcloudUrl ? { soundcloudUrl: track.soundcloudUrl } : {}),
    ...(track.soundcloudPlaylistId ? { soundcloudPlaylistId: track.soundcloudPlaylistId } : {}),
    ...(track.isLive ? { isLive: true } : {}),
    ...(track.isLive && track.audioUrl ? { audioUrl: track.audioUrl } : {}),
    ...(track.year ? { year: track.year } : {}),
    ...(track.isExplicit ? { isExplicit: true } : {}),
  };
}

export function compactQueueForParty(
  queue: MusicTrack[],
  queueIndex: number,
  maxItems = 35
): { queue: MusicTrack[]; queueIndex: number } {
  if (!Array.isArray(queue) || queue.length === 0) {
    return { queue: [], queueIndex: 0 };
  }
  const safeIndex = Math.max(0, Math.min(queue.length - 1, queueIndex));
  const start = Math.max(0, safeIndex - 1);
  const sliced = queue.slice(start, start + maxItems).map(compactTrackForParty);
  return { queue: sliced, queueIndex: safeIndex - start };
}

export function shouldAutoPromoteGuest(members: PartyMember[], myMemberId: string): boolean {
  if (!myMemberId || !Array.isArray(members) || members.length === 0) return false;
  if (members.some((m) => m.isHost)) return false;
  return members[0].id === myMemberId;
}

export function decideGuestControlAction(
  currentStatus: 'idle' | 'loading' | 'playing' | 'paused' | 'error',
  action: 'play' | 'pause' | 'seek'
): 'defer' | 'play' | 'pause' | 'seek' | 'reload' {
  if (currentStatus === 'loading') return 'defer';
  if (action === 'pause') return 'pause';
  if (action === 'seek') return 'seek';
  if (currentStatus === 'error' || currentStatus === 'idle') return 'reload';
  return 'play';
}

export function decideGuestStateSyncAction(
  currentStatus: 'idle' | 'loading' | 'playing' | 'paused' | 'error',
  sameTrack: boolean,
  remoteIsPlaying: boolean
): 'load_track' | 'defer' | 'reload' | 'pause' | 'reconcile' {
  if (!sameTrack) return 'load_track';
  if (currentStatus === 'loading') return 'defer';
  if (currentStatus === 'error' || currentStatus === 'idle') {
    return remoteIsPlaying ? 'reload' : 'pause';
  }
  return 'reconcile';
}

/**
 * Determines if an incoming sequenced packet is newer than the last applied packet
 * for a given host epoch. Prevents stale heartbeats or out-of-order packets from
 * rewinding state.
 */
export function shouldAcceptSequencedPacket(
  incomingEpoch: number | undefined,
  incomingSeq: number | undefined,
  lastEpoch: number,
  lastSeq: number
): boolean {
  const epoch = typeof incomingEpoch === 'number' ? incomingEpoch : 0;
  const seq = typeof incomingSeq === 'number' ? incomingSeq : 0;
  if (epoch < lastEpoch) return false;
  if (epoch > lastEpoch) return true;
  if (seq === 0 && lastSeq === 0) return true;
  return seq >= lastSeq;
}

interface SyncPing {
  t0: number;
  pingId: number;
}
interface SyncPong {
  to: string;
  t0: number;
  t1: number;
  pingId: number;
}

export class ListenTogetherClient {
  private static instance: ListenTogetherClient;
  private channel: RealtimeChannel | null = null;
  private partyCode: string | null = null;
  private memberId: string = '';
  private memberName: string = '';
  private isHost: boolean = false;
  private myJoinedAt = 0;
  private myStatus: 'playing' | 'paused' | 'buffering' = 'paused';
  private listeners: Set<PartyEventListener> = new Set();

  // Clock synchronization (multi-ping NTP burst + smoothing)
  private clockOffsetMs: number = 0;
  private hasSyncedClock = false;
  private lastRttMs: number | null = null;
  private clockSamples: ClockSample[] = [];
  private pingSeq = 0;
  private syncInterval: ReturnType<typeof setInterval> | null = null;
  private burstTimers: ReturnType<typeof setTimeout>[] = [];

  // Monotonic ordering & host epoch
  private hostEpoch = 1;
  private hostSeq = 0;
  private lastAppliedEpoch = 0;
  private lastAppliedSeq = 0;

  // Governance & presence state
  private roomSettings: PartyRoomSettings = { ...DEFAULT_ROOM_SETTINGS };
  private knownMembers: PartyMember[] = [];
  private seenMemberIds: Set<string> = new Set();
  private hostMissingTimer: ReturnType<typeof setTimeout> | null = null;
  private hostExplicitlyLeft = false;
  private subscribed = false;
  private connectOutcome: 'pending' | 'subscribed' | 'failed' = 'pending';
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalLeave = false;
  private visibilityListenerBound = false;
  private supabaseClient: SupabaseClient | null = null;

  public static getInstance(): ListenTogetherClient {
    if (!ListenTogetherClient.instance) {
      ListenTogetherClient.instance = new ListenTogetherClient();
    }
    return ListenTogetherClient.instance;
  }

  private constructor() {
    this.bindVisibilityListener();
  }

  private bindVisibilityListener() {
    if (this.visibilityListenerBound || typeof document === 'undefined') return;
    this.visibilityListenerBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.partyCode && !this.isHost && this.subscribed) {
        this.runClockSyncBurst(3);
        this.requestStateSync();
      }
    });
  }

  /** Host clock domain "now" for guests; local now for the host. */
  public getServerNowMs(): number {
    return Date.now() + (this.isHost ? 0 : this.clockOffsetMs);
  }

  /** playhead = positionMs + elapsed-since-anchor while playing */
  public computePlayheadMs(positionMs: number, anchorMs: number, isPlaying: boolean): number {
    return computePlayheadPositionMs(positionMs, anchorMs, isPlaying, this.getServerNowMs());
  }

  public get configured(): boolean {
    return isPartyBackendConfigured;
  }

  public get currentPartyCode(): string | null {
    return this.partyCode;
  }

  public get isCurrentHost(): boolean {
    return this.isHost;
  }

  public get myMemberId(): string {
    return this.memberId;
  }

  public get myName(): string {
    return this.memberName;
  }

  public get currentSettings(): PartyRoomSettings {
    return { ...this.roomSettings };
  }

  public get currentTelemetry(): { rttMs: number | null; clockOffsetMs: number } {
    return { rttMs: this.lastRttMs, clockOffsetMs: this.isHost ? 0 : this.clockOffsetMs };
  }

  // ---------------------------------------------------------------- create/join

  public async createParty(
    hostName: string,
    initialSettings?: Partial<PartyRoomSettings>
  ): Promise<{ code?: string; error?: string }> {
    const client = await getSupabaseClient();
    if (!client) return { error: 'Listen Together is not configured on this deployment.' };
    this.supabaseClient = client;
    this.leaveParty();

    this.intentionalLeave = false;
    this.memberId = `m_${Math.random().toString(36).slice(2, 10)}`;
    this.memberName = (hostName || 'Host').trim().slice(0, 32);
    this.isHost = true;
    this.myJoinedAt = Date.now();
    this.hostEpoch = Date.now();
    this.hostSeq = 0;
    this.clockOffsetMs = 0;
    this.hasSyncedClock = true;
    this.lastRttMs = 0;
    this.roomSettings = { ...DEFAULT_ROOM_SETTINGS, ...initialSettings };

    this.emit('connecting', { role: 'host' });

    for (let attempt = 0; attempt < 2; attempt++) {
      const code = makePartyCode();
      const channel = this.openChannel(code);
      const ok = await this.waitForSubscribe(channel);
      if (!ok) {
        this.teardownChannel();
        continue;
      }
      this.partyCode = code;
      this.reconnectAttempts = 0;
      this.emit('welcome', {
        code,
        role: 'host',
        memberId: this.memberId,
        settings: this.currentSettings,
      });
      return { code };
    }
    return { error: 'Could not create a party room. Check your connection and try again.' };
  }

  public async joinParty(code: string, memberName: string): Promise<{ success: boolean; error?: string }> {
    const client = await getSupabaseClient();
    if (!client) return { success: false, error: 'Listen Together is not configured on this deployment.' };
    this.supabaseClient = client;
    const cleanCode = code.trim().toUpperCase();
    if (!isValidPartyCode(cleanCode)) {
      return { success: false, error: 'Enter the 6-character party code.' };
    }
    this.leaveParty();

    this.intentionalLeave = false;
    this.memberId = `m_${Math.random().toString(36).slice(2, 10)}`;
    this.memberName = (memberName || 'Guest').trim().slice(0, 32);
    this.isHost = false;
    this.clockOffsetMs = 0;
    this.hasSyncedClock = false;
    this.lastRttMs = null;
    this.clockSamples = [];
    this.lastAppliedEpoch = 0;
    this.lastAppliedSeq = 0;
    this.myJoinedAt = Date.now();
    this.roomSettings = { ...DEFAULT_ROOM_SETTINGS };

    this.emit('connecting', { code: cleanCode, role: 'guest' });

    const channel = this.openChannel(cleanCode);
    const ok = await this.waitForSubscribe(channel);
    if (!ok) {
      this.teardownChannel();
      return { success: false, error: 'Could not connect to that room.' };
    }

    this.partyCode = cleanCode;
    this.reconnectAttempts = 0;
    this.send('hello', { memberId: this.memberId, name: this.memberName, joinedAt: this.myJoinedAt });
    this.emit('welcome', {
      code: cleanCode,
      role: 'guest',
      memberId: this.memberId,
      settings: this.currentSettings,
    });
    return { success: true };
  }

  public leaveParty(silent = false) {
    const wasHost = this.isHost;
    const code = this.partyCode;
    this.intentionalLeave = true;

    if (this.channel && this.supabaseClient && !silent) {
      try {
        if (wasHost && code) {
          this.channel.send({
            type: 'broadcast',
            event: 'party',
            payload: { kind: 'host_left', hostId: this.memberId },
          });
        }
      } catch {}
    }

    this.teardownChannel();
    this.partyCode = null;
    this.isHost = false;
    this.knownMembers = [];
    this.seenMemberIds.clear();
    this.hostExplicitlyLeft = false;
    this.clockSamples = [];
    this.hasSyncedClock = false;
    this.lastRttMs = null;
    this.clockOffsetMs = 0;
    this.lastAppliedEpoch = 0;
    this.lastAppliedSeq = 0;
    if (code && !silent) this.emit('bye', { code });
  }

  private clearHostMissingTimer() {
    if (this.hostMissingTimer) {
      clearTimeout(this.hostMissingTimer);
      this.hostMissingTimer = null;
    }
  }

  private teardownChannel() {
    this.clearHostMissingTimer();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    this.clearBurstTimers();
    if (this.channel && this.supabaseClient) {
      try {
        this.supabaseClient.removeChannel(this.channel);
      } catch {}
    }
    this.channel = null;
    this.subscribed = false;
  }

  private clearBurstTimers() {
    for (const t of this.burstTimers) clearTimeout(t);
    this.burstTimers = [];
  }

  // ---------------------------------------------------------------- host publish API

  /** Update presence playback health (`playing` / `paused` / `buffering`) */
  public updatePresenceStatus(status: 'playing' | 'paused' | 'buffering') {
    if (this.myStatus === status || !this.channel || !this.subscribed) return;
    this.myStatus = status;
    try {
      void this.channel.track({
        id: this.memberId,
        name: this.memberName,
        isHost: this.isHost,
        joinedAt: this.myJoinedAt,
        status: this.myStatus,
      });
    } catch {}
  }

  /** Host: publish the full playback snapshot (track, queue, position anchor, settings). */
  public publishState(state: Omit<RemotePlaybackState, 'anchorMs' | 'seq' | 'epoch' | 'hostId'>) {
    if (!this.isHost || !this.channel) return;
    const seq = ++this.hostSeq;
    const payload: RemotePlaybackState = {
      ...state,
      anchorMs: Date.now(),
      seq,
      epoch: this.hostEpoch,
      hostId: this.memberId,
      settings: this.currentSettings,
    };
    this.send('state', payload);
  }

  /** Host: publish a transport control, stamped with monotonic seq & host clock. */
  public publishControl(control: Omit<RemoteControl, 'seq' | 'epoch' | 'anchorMs'>) {
    if (!this.isHost || !this.channel) return;
    const seq = ++this.hostSeq;
    this.send('control', {
      ...control,
      anchorMs: Date.now(),
      seq,
      epoch: this.hostEpoch,
    });
  }

  /** Host: update & broadcast room governance settings (`controlMode`, `allowGuestQueue`, `isLocked`). */
  public updateRoomSettings(patch: Partial<PartyRoomSettings>) {
    if (!this.isHost || !this.channel) return;
    this.roomSettings = { ...this.roomSettings, ...patch };
    const seq = ++this.hostSeq;
    this.send('room_settings', {
      settings: this.currentSettings,
      updatedBy: this.memberName,
      seq,
      epoch: this.hostEpoch,
    });
    this.emit('room_settings', { settings: this.currentSettings, updatedBy: this.memberName });
  }

  /** Host: transfer crown to another listener in the room. */
  public transferHost(targetMemberId: string) {
    if (!this.isHost || !this.channel || targetMemberId === this.memberId) return;
    this.send('transfer_host', {
      to: targetMemberId,
      fromId: this.memberId,
      fromName: this.memberName,
      newEpoch: this.hostEpoch + 1,
    });
    this.isHost = false;
    this.hasSyncedClock = false;
    this.clockSamples = [];
    try {
      void this.channel.track({
        id: this.memberId,
        name: this.memberName,
        isHost: false,
        joinedAt: this.myJoinedAt,
        status: this.myStatus,
      });
    } catch {}
    this.startClockSync();
    this.emit('room_settings', { settings: this.currentSettings });
    this.emit('welcome', {
      code: this.partyCode,
      role: 'guest',
      memberId: this.memberId,
      settings: this.currentSettings,
    });
  }

  /** Host: remove a listener from the room. */
  public kickMember(targetMemberId: string, reason = 'Removed from the party by host') {
    if (!this.isHost || !this.channel || targetMemberId === this.memberId) return;
    this.send('kick_member', { to: targetMemberId, reason, by: this.memberName });
  }

  // ---------------------------------------------------------------- collaborative & social API

  /** Anyone in the room can chat. */
  public sendChat(text: string) {
    const clean = String(text || '').trim().slice(0, 240);
    if (!clean || !this.channel) return;
    this.send('chat', {
      id: `${this.memberId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId: this.memberId,
      name: this.memberName,
      text: clean,
      ts: Date.now(),
      isHost: this.isHost,
    });
  }

  /** Anyone in the room can send a live emoji reaction burst. */
  public sendReaction(emoji: string) {
    if (!this.channel || !emoji) return;
    this.send('reaction', {
      id: `rx-${this.memberId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      emoji,
      memberId: this.memberId,
      name: this.memberName,
      ts: Date.now(),
    });
  }

  /** Guest -> Host: request transport action in Open DJ mode. */
  public requestRemoteControl(action: RemoteControlAction, data?: { positionMs?: number; trackId?: string }) {
    if (!this.channel || this.isHost) return;
    this.send('remote_control', {
      action,
      ...data,
      memberId: this.memberId,
      name: this.memberName,
    });
  }

  /** Guest -> Host: queue or play-next a track when Collaborative Queue is enabled. */
  public sendQueueAdd(track: MusicTrack, playNext = false) {
    if (!this.channel) return;
    this.send('queue_add', {
      track,
      playNext,
      memberId: this.memberId,
      name: this.memberName,
    });
  }

  /** Guest -> Host: remove track from queue (if permitted). */
  public sendQueueRemove(index: number, trackId: string) {
    if (!this.channel) return;
    this.send('queue_remove', {
      index,
      trackId,
      memberId: this.memberId,
      name: this.memberName,
    });
  }

  /** Guest -> Host: cast democratic vote to skip the current track. */
  public sendVoteSkip(trackId: string) {
    if (!this.channel || !trackId) return;
    this.send('vote_skip', {
      trackId,
      memberId: this.memberId,
      name: this.memberName,
    });
  }

  /** Guest -> host: ask for a fresh state snapshot addressed to us. */
  public requestStateSync() {
    if (!this.channel || this.isHost) return;
    this.send('state_request', { memberId: this.memberId });
  }

  /** Guest -> host promotion after host leaves or transfers crown. */
  private promoteToHost(newEpoch?: number) {
    if (this.isHost || !this.channel) return;
    this.isHost = true;
    this.hostEpoch = Math.max(Date.now(), newEpoch || 0);
    this.hostSeq = 0;
    this.clockOffsetMs = 0;
    this.hasSyncedClock = true;
    this.lastRttMs = 0;
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    this.clearBurstTimers();
    try {
      void this.channel.track({
        id: this.memberId,
        name: this.memberName,
        isHost: true,
        joinedAt: this.myJoinedAt,
        status: this.myStatus,
      });
    } catch {}
    this.emit('telemetry', { rttMs: 0, clockOffsetMs: 0 });
    this.emit('promoted', { memberId: this.memberId });
  }

  // ---------------------------------------------------------------- internals

  private openChannel(code: string): RealtimeChannel {
    this.subscribed = false;
    this.connectOutcome = 'pending';
    const channelName = `lt-party-${code}`;
    const channel = this.supabaseClient!.channel(channelName, {
      config: {
        presence: { key: this.memberId },
        broadcast: { self: false, ack: false },
      },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<PartyMember>();
        const byId = new Map<string, PartyMember>();
        for (const presences of Object.values(state)) {
          for (const p of presences as any[]) {
            if (p?.name) {
              const id = p.id || p.name;
              byId.set(id, {
                id,
                name: p.name,
                isHost: !!p.isHost,
                joinedAt: p.joinedAt,
                status: p.status,
              });
            }
          }
        }
        const members = Array.from(byId.values()).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
        this.knownMembers = members;
        this.emit('members', { members });

        // Resolve rare dual-host split-brain: earliest-joined host wins cleanly
        if (this.isHost) {
          const olderHost = members.find(
            (m) => m.isHost && m.id !== this.memberId && (m.joinedAt || 0) < this.myJoinedAt
          );
          if (olderHost) {
            this.isHost = false;
            this.hasSyncedClock = false;
            this.clockSamples = [];
            try {
              void channel.track({
                id: this.memberId,
                name: this.memberName,
                isHost: false,
                joinedAt: this.myJoinedAt,
                status: this.myStatus,
              });
            } catch {}
            this.startClockSync();
            this.emit('welcome', {
              code: this.partyCode,
              role: 'guest',
              memberId: this.memberId,
              settings: this.currentSettings,
            });
            this.requestStateSync();
            return;
          }
        }

        // Host migration: wait for grace period so brief mobile/desktop reconnects
        // never cause split-brain host hijacking.
        if (members.some((m) => m.isHost)) {
          this.hostExplicitlyLeft = false;
          this.clearHostMissingTimer();
        } else if (!this.isHost && shouldAutoPromoteGuest(members, this.memberId)) {
          if (!this.hostMissingTimer) {
            const delay = this.hostExplicitlyLeft
              ? HOST_LEFT_PROMOTION_DELAY_MS
              : HOST_PROMOTION_GRACE_MS;
            this.hostMissingTimer = setTimeout(() => {
              this.hostMissingTimer = null;
              if (!this.channel || !this.subscribed || this.isHost) return;
              if (shouldAutoPromoteGuest(this.knownMembers, this.memberId)) {
                this.promoteToHost();
              }
            }, delay);
          }
        } else {
          this.clearHostMissingTimer();
        }

        // Only emit member_joined for genuinely unseen listener IDs (prevents
        // flooding 35-track state snapshots on routine playing/buffering updates).
        const newlyJoined = members.filter(
          (m) => m.id !== this.memberId && !this.seenMemberIds.has(m.id)
        );
        for (const m of members) this.seenMemberIds.add(m.id);
        if (this.isHost && newlyJoined.length > 0) {
          this.emit('member_joined', { members, newMembers: newlyJoined });
        }
      })
      .on('broadcast', { event: 'party' }, ({ payload }: { payload: any }) => {
        this.handleBroadcast(payload);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          this.subscribed = true;
          this.connectOutcome = 'subscribed';
          this.reconnectAttempts = 0;
          try {
            await channel.track({
              id: this.memberId,
              name: this.memberName,
              isHost: this.isHost,
              joinedAt: this.myJoinedAt,
              status: this.myStatus,
            });
          } catch {}
          if (!this.isHost) {
            this.startClockSync();
            // Request state on connect/reconnect
            if (this.partyCode) this.requestStateSync();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          this.subscribed = false;
          if (this.connectOutcome === 'pending') {
            this.connectOutcome = 'failed';
          }
          if (!this.intentionalLeave && this.partyCode) {
            this.scheduleReconnect();
          } else if (!this.intentionalLeave && this.partyCode) {
            this.emit('error', { message: 'Lost connection to the party room.' });
          }
        }
      });

    this.channel = channel;
    return channel;
  }

  private scheduleReconnect() {
    if (this.reconnectTimer || this.intentionalLeave || !this.partyCode) return;
    if (this.reconnectAttempts >= 4) {
      this.emit('error', { message: 'Connection lost. Tap Sync or rejoin the room.' });
      return;
    }
    const delayMs = Math.min(8000, 1000 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.emit('connecting', { role: this.isHost ? 'host' : 'guest', reconnecting: true });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.intentionalLeave || !this.partyCode || !this.supabaseClient) return;
      const code = this.partyCode;
      if (this.channel) {
        try {
          this.supabaseClient.removeChannel(this.channel);
        } catch {}
        this.channel = null;
      }
      this.openChannel(code);
    }, delayMs);
  }

  private waitForSubscribe(channel: RealtimeChannel): Promise<boolean> {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        clearInterval(check);
        resolve(this.subscribed);
      }, 5000);
      const check = setInterval(() => {
        if (this.subscribed || this.connectOutcome === 'failed') {
          clearTimeout(timeout);
          clearInterval(check);
          resolve(this.subscribed);
        }
      }, 60);
      void channel;
    });
  }

  private send(kind: string, payload: any) {
    if (!this.channel) return;
    try {
      this.channel.send({ type: 'broadcast', event: 'party', payload: { kind, ...payload } });
    } catch {}
  }

  private handleBroadcast(raw: any) {
    if (!raw || typeof raw !== 'object') return;
    const kind = raw.kind as string;
    const addressedToMe = !raw.to || raw.to === this.memberId;

    switch (kind) {
      case 'state': {
        if (!addressedToMe) break;
        if (!shouldAcceptSequencedPacket(raw.epoch, raw.seq, this.lastAppliedEpoch, this.lastAppliedSeq)) {
          break;
        }
        this.lastAppliedEpoch = typeof raw.epoch === 'number' ? raw.epoch : this.lastAppliedEpoch;
        this.lastAppliedSeq = typeof raw.seq === 'number' ? raw.seq : this.lastAppliedSeq;
        if (raw.settings) {
          this.roomSettings = { ...DEFAULT_ROOM_SETTINGS, ...raw.settings };
          this.emit('room_settings', { settings: this.currentSettings });
        }
        this.emit('state', raw as RemotePlaybackState & { kind: string });
        break;
      }
      case 'control': {
        if (!addressedToMe) break;
        if (!shouldAcceptSequencedPacket(raw.epoch, raw.seq, this.lastAppliedEpoch, this.lastAppliedSeq)) {
          break;
        }
        this.lastAppliedEpoch = typeof raw.epoch === 'number' ? raw.epoch : this.lastAppliedEpoch;
        this.lastAppliedSeq = typeof raw.seq === 'number' ? raw.seq : this.lastAppliedSeq;
        this.emit('control', raw as RemoteControl & { kind: string });
        break;
      }
      case 'hello': {
        if (this.isHost && raw.memberId) {
          if (this.roomSettings.isLocked && !this.knownMembers.some((m) => m.id === raw.memberId)) {
            this.send('room_locked', { to: raw.memberId });
            break;
          }
          this.emit('member_joined', { hello: raw });
        }
        break;
      }
      case 'room_locked': {
        if (raw.to === this.memberId) {
          this.emit('room_locked', { message: 'This room is currently locked by the host.' });
          this.leaveParty(true);
        }
        break;
      }
      case 'kick_member': {
        if (raw.to === this.memberId) {
          this.emit('kicked', { reason: raw.reason || 'You were removed from the party.' });
          this.leaveParty(true);
        }
        break;
      }
      case 'transfer_host': {
        if (raw.to === this.memberId) {
          this.promoteToHost(raw.newEpoch);
        }
        break;
      }
      case 'room_settings': {
        if (raw.settings) {
          this.roomSettings = { ...DEFAULT_ROOM_SETTINGS, ...raw.settings };
          this.emit('room_settings', {
            settings: this.currentSettings,
            updatedBy: raw.updatedBy,
          });
        }
        break;
      }
      case 'sync_request': {
        if (this.isHost && raw.ping) {
          const ping = raw.ping as SyncPing;
          this.send('sync_response', {
            to: raw.memberId,
            t0: ping.t0,
            t1: Date.now(),
            pingId: ping.pingId,
          } satisfies SyncPong);
        }
        break;
      }
      case 'sync_response': {
        if (raw.to === this.memberId && typeof raw.t0 === 'number' && typeof raw.t1 === 'number') {
          const now = Date.now();
          const rttMs = Math.max(0, now - raw.t0);
          const offsetMs = raw.t1 - (raw.t0 + rttMs / 2);
          this.clockSamples = [
            ...this.clockSamples.slice(-7),
            { rttMs, offsetMs, receivedAt: now },
          ];
          const picked = pickBestClockSample(this.clockSamples, this.clockOffsetMs, this.hasSyncedClock);
          if (picked) {
            this.clockOffsetMs = picked.offsetMs;
            this.lastRttMs = picked.bestRttMs;
            this.hasSyncedClock = true;
            this.emit('telemetry', { rttMs: this.lastRttMs, clockOffsetMs: this.clockOffsetMs });
          }
        }
        break;
      }
      case 'host_left': {
        if (!this.isHost) {
          this.hostExplicitlyLeft = true;
          this.emit('host_left', {});
          if (shouldAutoPromoteGuest(this.knownMembers, this.memberId)) {
            this.clearHostMissingTimer();
            this.hostMissingTimer = setTimeout(() => {
              this.hostMissingTimer = null;
              if (!this.channel || !this.subscribed || this.isHost) return;
              if (shouldAutoPromoteGuest(this.knownMembers, this.memberId)) {
                this.promoteToHost();
              }
            }, HOST_LEFT_PROMOTION_DELAY_MS);
          }
        }
        break;
      }
      case 'chat': {
        this.emit('chat', raw);
        break;
      }
      case 'reaction': {
        this.emit('reaction', raw);
        break;
      }
      case 'remote_control': {
        if (this.isHost && this.roomSettings.controlMode === 'everyone') {
          this.emit('remote_control', raw);
        }
        break;
      }
      case 'queue_add': {
        if (this.isHost && this.roomSettings.allowGuestQueue && raw.track) {
          this.emit('queue_add', raw);
        }
        break;
      }
      case 'queue_remove': {
        if (
          this.isHost &&
          (this.roomSettings.controlMode === 'everyone' || this.roomSettings.allowGuestQueue)
        ) {
          this.emit('queue_remove', raw);
        }
        break;
      }
      case 'vote_skip': {
        if (this.isHost && raw.trackId && raw.memberId) {
          this.emit('vote_skip', raw);
        }
        break;
      }
      case 'state_request': {
        this.emit('state_request', raw);
        break;
      }
    }
  }

  /** Run a rapid N-ping burst so guests converge on the lowest-jitter offset in <1s. */
  public runClockSyncBurst(count = 4) {
    if (!this.channel || this.isHost) return;
    this.clearBurstTimers();
    for (let i = 0; i < count; i++) {
      const t = setTimeout(() => {
        if (!this.channel || this.isHost) return;
        this.send('sync_request', {
          memberId: this.memberId,
          ping: { t0: Date.now(), pingId: ++this.pingSeq } satisfies SyncPing,
        });
      }, i * 200);
      this.burstTimers.push(t);
    }
  }

  /** Periodic clock re-sync for guests (burst on join, steady 15s check thereafter). */
  private startClockSync() {
    if (this.syncInterval) clearInterval(this.syncInterval);
    this.runClockSyncBurst(4);
    this.syncInterval = setInterval(() => {
      if (!this.channel || this.isHost) return;
      this.send('sync_request', {
        memberId: this.memberId,
        ping: { t0: Date.now(), pingId: ++this.pingSeq } satisfies SyncPing,
      });
    }, 15_000);
  }

  public subscribe(listener: PartyEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(type: PartyEventType, payload: any) {
    this.listeners.forEach((fn) => {
      try {
        fn(type, payload);
      } catch {}
    });
  }
}

export const listenTogetherClient = ListenTogetherClient.getInstance();

// Keep legacy type exports used elsewhere
export type { PartyMember, PartyState };
