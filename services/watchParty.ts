import { getSupabaseClient, isAppCacheConfigured } from '../src/lib/appCache';
import type { RealtimeChannel } from '@supabase/supabase-js';

export type WatchPartyEventType = 'sync' | 'reaction' | 'chat';

export interface WatchPartySyncPayload {
  id: string;
  senderId: string;
  action: 'play' | 'pause' | 'seek';
  timeSec: number;
  sentAt: number;
}

export interface WatchPartyReactionPayload {
  id: string;
  senderId: string;
  emoji: string;
  sentAt: number;
}

export interface WatchPartyChatPayload {
  id: string;
  senderId: string;
  name: string;
  text: string;
  sentAt: number;
}

export type WatchPartyMessage =
  | { type: 'sync'; payload: WatchPartySyncPayload }
  | { type: 'reaction'; payload: WatchPartyReactionPayload }
  | { type: 'chat'; payload: WatchPartyChatPayload };

export interface WatchPartyPresenceMember {
  id: string;
  name: string;
  joinedAt: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_REGEX = /^[A-Z0-9]{4,12}$/;

export function isWatchPartyRealtimeAvailable(): boolean {
  return isAppCacheConfigured;
}

export function normalizePartyCode(raw: string | null | undefined): string {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidPartyCode(raw: string | null | undefined): boolean {
  return CODE_REGEX.test(normalizePartyCode(raw));
}

export function generatePartyCode(length = 6): string {
  const safeLen = Math.min(12, Math.max(4, length));
  let code = '';
  const bytes = new Uint8Array(safeLen);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < safeLen; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < safeLen; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

export function buildWatchPartyInviteUrl(baseUrl: string, code: string, timeSec?: number): string {
  const cleanCode = normalizePartyCode(code);
  const url = new URL(baseUrl);
  url.searchParams.set('party', cleanCode);
  if (typeof timeSec === 'number' && Number.isFinite(timeSec) && timeSec > 0) {
    url.searchParams.set('t', String(Math.floor(timeSec)));
  } else {
    url.searchParams.delete('t');
  }
  return url.toString();
}

export function parseWatchPartyFromSearch(search: string): { code: string | null; timeSec: number | null } {
  const params = new URLSearchParams(search);
  const rawCode = params.get('party');
  const code = isValidPartyCode(rawCode) ? normalizePartyCode(rawCode) : null;
  const rawTime = params.get('t');
  const parsedTime = rawTime !== null ? Number(rawTime) : NaN;
  const timeSec = Number.isFinite(parsedTime) && parsedTime >= 0 ? Math.floor(parsedTime) : null;
  return { code, timeSec };
}

export function makeMessageId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface WatchPartySession {
  code: string;
  mode: 'realtime' | 'link-only';
  selfId: string;
  sendSync: (action: 'play' | 'pause' | 'seek', timeSec: number) => void;
  sendReaction: (emoji: string) => void;
  sendChat: (text: string) => void;
  leave: () => void;
}

export interface WatchPartyCallbacks {
  onStatus: (status: 'connecting' | 'connected' | 'link-only' | 'error') => void;
  onMembers: (members: WatchPartyPresenceMember[]) => void;
  onSync: (payload: WatchPartySyncPayload) => void;
  onReaction: (payload: WatchPartyReactionPayload) => void;
  onChat: (payload: WatchPartyChatPayload) => void;
}

const ALLOWED_REACTIONS = new Set(['🔥', '😂', '😮', '👏', '⚽', '❤️', '🍿']);

export async function joinWatchPartySession(
  rawCode: string,
  displayName: string,
  callbacks: WatchPartyCallbacks
): Promise<WatchPartySession> {
  const code = normalizePartyCode(rawCode);
  const selfId = makeMessageId();
  const safeName = (displayName || 'Viewer').trim().slice(0, 24) || 'Viewer';
  const seenIds = new Set<string>();

  const rememberId = (id: string): boolean => {
    if (!id || seenIds.has(id)) return false;
    seenIds.add(id);
    if (seenIds.size > 400) {
      const oldest = seenIds.values().next().value;
      if (oldest) seenIds.delete(oldest);
    }
    return true;
  };

  const noop = () => {};
  if (!isValidPartyCode(code)) {
    callbacks.onStatus('error');
    return { code, mode: 'link-only', selfId, sendSync: noop, sendReaction: noop, sendChat: noop, leave: noop };
  }

  if (!isAppCacheConfigured) {
    callbacks.onStatus('link-only');
    callbacks.onMembers([{ id: selfId, name: safeName, joinedAt: Date.now() }]);
    return { code, mode: 'link-only', selfId, sendSync: noop, sendReaction: noop, sendChat: noop, leave: noop };
  }

  callbacks.onStatus('connecting');
  const client = await getSupabaseClient();
  if (!client) {
    callbacks.onStatus('link-only');
    callbacks.onMembers([{ id: selfId, name: safeName, joinedAt: Date.now() }]);
    return { code, mode: 'link-only', selfId, sendSync: noop, sendReaction: noop, sendChat: noop, leave: noop };
  }

  let channel: RealtimeChannel | null = client.channel(`wp-party-${code}`, {
    config: {
      broadcast: { self: false },
      presence: { key: selfId },
    },
  });

  const emitMembers = () => {
    if (!channel) return;
    const state = channel.presenceState<WatchPartyPresenceMember>();
    const list: WatchPartyPresenceMember[] = [];
    for (const entries of Object.values(state)) {
      if (Array.isArray(entries) && entries.length > 0) {
        const latest = entries[entries.length - 1];
        if (latest?.id) list.push(latest);
      }
    }
    list.sort((a, b) => a.joinedAt - b.joinedAt);
    callbacks.onMembers(list);
  };

  channel
    .on('presence', { event: 'sync' }, emitMembers)
    .on('broadcast', { event: 'sync' }, ({ payload }) => {
      const msg = payload as WatchPartySyncPayload;
      if (!msg || !rememberId(msg.id) || msg.senderId === selfId) return;
      if (typeof msg.timeSec !== 'number' || !Number.isFinite(msg.timeSec)) return;
      callbacks.onSync(msg);
    })
    .on('broadcast', { event: 'reaction' }, ({ payload }) => {
      const msg = payload as WatchPartyReactionPayload;
      if (!msg || !rememberId(msg.id) || !ALLOWED_REACTIONS.has(msg.emoji)) return;
      callbacks.onReaction(msg);
    })
    .on('broadcast', { event: 'chat' }, ({ payload }) => {
      const msg = payload as WatchPartyChatPayload;
      if (!msg || !rememberId(msg.id) || typeof msg.text !== 'string') return;
      const cleanText = msg.text.trim().slice(0, 240);
      if (!cleanText) return;
      callbacks.onChat({ ...msg, text: cleanText, name: (msg.name || 'Viewer').slice(0, 24) });
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        callbacks.onStatus('connected');
        try {
          await channel?.track({ id: selfId, name: safeName, joinedAt: Date.now() });
        } catch {}
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        callbacks.onStatus('error');
      }
    });

  return {
    code,
    mode: 'realtime',
    selfId,
    sendSync: (action, timeSec) => {
      if (!channel) return;
      const payload: WatchPartySyncPayload = {
        id: makeMessageId(),
        senderId: selfId,
        action,
        timeSec: Math.max(0, Math.floor(timeSec)),
        sentAt: Date.now(),
      };
      rememberId(payload.id);
      void channel.send({ type: 'broadcast', event: 'sync', payload });
    },
    sendReaction: (emoji) => {
      if (!channel || !ALLOWED_REACTIONS.has(emoji)) return;
      const payload: WatchPartyReactionPayload = {
        id: makeMessageId(),
        senderId: selfId,
        emoji,
        sentAt: Date.now(),
      };
      rememberId(payload.id);
      callbacks.onReaction(payload);
      void channel.send({ type: 'broadcast', event: 'reaction', payload });
    },
    sendChat: (text) => {
      if (!channel) return;
      const cleanText = text.trim().slice(0, 240);
      if (!cleanText) return;
      const payload: WatchPartyChatPayload = {
        id: makeMessageId(),
        senderId: selfId,
        name: safeName,
        text: cleanText,
        sentAt: Date.now(),
      };
      rememberId(payload.id);
      callbacks.onChat(payload);
      void channel.send({ type: 'broadcast', event: 'chat', payload });
    },
    leave: () => {
      if (!channel) return;
      const c = channel;
      channel = null;
      void client.removeChannel(c);
    },
  };
}
