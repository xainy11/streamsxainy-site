import { create } from 'zustand';
import {
  PartyChatMessage,
  PartyMember,
  PartyReaction,
  PartyRoomSettings,
  PartySyncTelemetry,
} from '../types';
import { DEFAULT_ROOM_SETTINGS, listenTogetherClient } from '../api/listenTogether';

const NAME_KEY = 'xainy_party_name';
const LAST_SESSION_KEY = 'xainy_party_last_session';

export interface SavedPartySession {
  code: string;
  name: string;
  wasHost: boolean;
  savedAt: number;
}

const loadStoredName = (): string => {
  try {
    return localStorage.getItem(NAME_KEY) || 'Listener';
  } catch {
    return 'Listener';
  }
};

const loadLastSession = (): SavedPartySession | null => {
  try {
    const raw = sessionStorage.getItem(LAST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedPartySession;
    // Only suggest rejoining sessions saved within the last 3 hours
    if (parsed?.code && Date.now() - (parsed.savedAt || 0) < 3 * 3600 * 1000) {
      return parsed;
    }
    sessionStorage.removeItem(LAST_SESSION_KEY);
  } catch {}
  return null;
};

const saveLastSession = (session: SavedPartySession | null) => {
  try {
    if (!session) sessionStorage.removeItem(LAST_SESSION_KEY);
    else sessionStorage.setItem(LAST_SESSION_KEY, JSON.stringify(session));
  } catch {}
};

export type PartyConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface ListenTogetherStoreState {
  isModalOpen: boolean;
  activeTab: 'room' | 'queue' | 'chat';
  prefillJoinCode: string | null;

  activeCode: string | null;
  isHost: boolean;
  memberId: string;
  userName: string;
  connectionStatus: PartyConnectionStatus;
  error: string | null;
  hostLeft: boolean;

  members: PartyMember[];
  roomSettings: PartyRoomSettings;
  chatMessages: PartyChatMessage[];
  unreadChatCount: number;
  reactions: PartyReaction[];
  voteSkipTrackId: string | null;
  voteSkipVoters: string[];
  queuedByMap: Record<string, string>;
  telemetry: PartySyncTelemetry;
  autoplayBlocked: boolean;
  lastSession: SavedPartySession | null;

  // UI & actions
  openModal: (prefillCode?: string | null) => void;
  closeModal: () => void;
  setActiveTab: (tab: 'room' | 'queue' | 'chat') => void;
  setUserName: (name: string) => void;
  setError: (error: string | null) => void;
  setAutoplayBlocked: (blocked: boolean) => void;
  setDriftMs: (driftMs: number) => void;
  setTrackQueuedBy: (trackId: string, byName: string) => void;
  setVoteSkipState: (trackId: string | null, voterIds: string[]) => void;
  addLocalChatMessage: (text: string) => void;
  addSystemMessage: (text: string) => void;
  pushReaction: (reaction: PartyReaction) => void;
  dismissLastSession: () => void;
  resetRoom: () => void;
}

let clientBound = false;

export const useListenTogetherStore = create<ListenTogetherStoreState>((set, get) => {
  if (!clientBound) {
    clientBound = true;
    listenTogetherClient.subscribe((type, payload) => {
      const state = get();

      switch (type) {
        case 'connecting': {
          set({
            connectionStatus: payload?.reconnecting ? 'reconnecting' : 'connecting',
            error: null,
          });
          break;
        }
        case 'welcome': {
          const code = payload?.code || listenTogetherClient.currentPartyCode;
          const isHost = payload?.role === 'host';
          const memberId = payload?.memberId || listenTogetherClient.myMemberId;
          const settings = payload?.settings || DEFAULT_ROOM_SETTINGS;
          if (code) {
            const session: SavedPartySession = {
              code,
              name: state.userName,
              wasHost: isHost,
              savedAt: Date.now(),
            };
            saveLastSession(session);
            set({ lastSession: session });
          }
          set({
            activeCode: code,
            isHost,
            memberId,
            roomSettings: settings,
            connectionStatus: 'connected',
            error: null,
            hostLeft: false,
            voteSkipTrackId: null,
            voteSkipVoters: [],
          });
          get().addSystemMessage(
            isHost ? `Started Listen Together party ${code}` : `Joined party ${code}`
          );
          break;
        }
        case 'members': {
          const incoming: PartyMember[] = Array.isArray(payload?.members) ? payload.members : [];
          const prevIds = new Set(state.members.map((m) => m.id));
          if (state.members.length > 0) {
            for (const m of incoming) {
              if (!prevIds.has(m.id) && m.id !== state.memberId) {
                get().addSystemMessage(`${m.name} joined the room`);
              }
            }
          }
          set({ members: incoming });
          break;
        }
        case 'telemetry': {
          set({
            telemetry: {
              ...state.telemetry,
              rttMs: typeof payload?.rttMs === 'number' ? payload.rttMs : state.telemetry.rttMs,
              clockOffsetMs:
                typeof payload?.clockOffsetMs === 'number'
                  ? payload.clockOffsetMs
                  : state.telemetry.clockOffsetMs,
              lastSyncAt: Date.now(),
            },
          });
          break;
        }
        case 'room_settings': {
          if (payload?.settings) {
            set({ roomSettings: payload.settings });
            if (payload.updatedBy) {
              const modeLabel =
                payload.settings.controlMode === 'everyone' ? 'Open DJ' : 'Host Only';
              get().addSystemMessage(
                `${payload.updatedBy} updated room settings (${modeLabel}${
                  payload.settings.allowGuestQueue ? ' · Guest Queue On' : ''
                }${payload.settings.isLocked ? ' · Locked' : ''})`
              );
            }
          }
          break;
        }
        case 'state': {
          if (payload?.voteSkip) {
            set({
              voteSkipTrackId: payload.voteSkip.trackId || null,
              voteSkipVoters: Array.isArray(payload.voteSkip.voterIds)
                ? payload.voteSkip.voterIds
                : [],
            });
          }
          if (payload?.queuedByMap) {
            set({ queuedByMap: payload.queuedByMap });
          }
          set({
            connectionStatus: 'connected',
            telemetry: { ...state.telemetry, lastSyncAt: Date.now() },
          });
          break;
        }
        case 'chat': {
          if (!payload?.text) break;
          const id = payload.id || `${payload.memberId}-${payload.ts}`;
          // Idempotent guard
          if (state.chatMessages.some((m) => m.id === id)) break;
          const msg: PartyChatMessage = {
            id,
            memberId: payload.memberId || '',
            name: payload.name || 'Guest',
            text: payload.text,
            ts: payload.ts || Date.now(),
            kind: 'chat',
            isHost: !!payload.isHost,
          };
          const viewingChat = state.isModalOpen && state.activeTab === 'chat';
          set({
            chatMessages: [...state.chatMessages.slice(-119), msg],
            unreadChatCount: viewingChat ? 0 : state.unreadChatCount + 1,
          });
          break;
        }
        case 'reaction': {
          if (!payload?.emoji) break;
          const id = payload.id || `rx-${payload.memberId}-${payload.ts}`;
          if (state.reactions.some((r) => r.id === id)) break;
          get().pushReaction({
            id,
            emoji: payload.emoji,
            memberId: payload.memberId || '',
            name: payload.name || 'Listener',
            ts: payload.ts || Date.now(),
          });
          break;
        }
        case 'host_left': {
          set({ hostLeft: true });
          get().addSystemMessage('Host left — promoting longest-listening member…');
          break;
        }
        case 'promoted': {
          set({ isHost: true, hostLeft: false });
          if (state.activeCode) {
            const session: SavedPartySession = {
              code: state.activeCode,
              name: state.userName,
              wasHost: true,
              savedAt: Date.now(),
            };
            saveLastSession(session);
            set({ lastSession: session });
          }
          get().addSystemMessage('You are now hosting the room');
          break;
        }
        case 'kicked': {
          saveLastSession(null);
          set({
            activeCode: null,
            isHost: false,
            members: [],
            connectionStatus: 'error',
            error: payload?.reason || 'You were removed from the party.',
            lastSession: null,
            autoplayBlocked: false,
          });
          break;
        }
        case 'room_locked': {
          set({
            activeCode: null,
            isHost: false,
            members: [],
            connectionStatus: 'error',
            error: payload?.message || 'This room is locked by the host.',
          });
          break;
        }
        case 'error': {
          set({
            connectionStatus: 'error',
            error: payload?.message || 'Connection issue with party room.',
          });
          break;
        }
        case 'bye': {
          get().resetRoom();
          break;
        }
      }
    });
  }

  return {
    isModalOpen: false,
    activeTab: 'room',
    prefillJoinCode: null,

    activeCode: listenTogetherClient.currentPartyCode,
    isHost: listenTogetherClient.isCurrentHost,
    memberId: listenTogetherClient.myMemberId,
    userName: loadStoredName(),
    connectionStatus: listenTogetherClient.currentPartyCode ? 'connected' : 'idle',
    error: null,
    hostLeft: false,

    members: [],
    roomSettings: { ...DEFAULT_ROOM_SETTINGS },
    chatMessages: [],
    unreadChatCount: 0,
    reactions: [],
    voteSkipTrackId: null,
    voteSkipVoters: [],
    queuedByMap: {},
    telemetry: { rttMs: null, clockOffsetMs: 0, driftMs: 0, lastSyncAt: null },
    autoplayBlocked: false,
    lastSession: loadLastSession(),

    openModal: (prefillCode) =>
      set((state) => ({
        isModalOpen: true,
        prefillJoinCode:
          prefillCode !== undefined
            ? prefillCode
              ? prefillCode.trim().toUpperCase().slice(0, 6)
              : null
            : state.prefillJoinCode,
        unreadChatCount: state.activeTab === 'chat' ? 0 : state.unreadChatCount,
      })),

    closeModal: () => set({ isModalOpen: false, prefillJoinCode: null }),

    setActiveTab: (tab) =>
      set((state) => ({
        activeTab: tab,
        unreadChatCount: tab === 'chat' ? 0 : state.unreadChatCount,
      })),

    setUserName: (name) => {
      try {
        localStorage.setItem(NAME_KEY, name);
      } catch {}
      set({ userName: name });
    },

    setError: (error) => set({ error }),

    setAutoplayBlocked: (autoplayBlocked) => set({ autoplayBlocked }),

    setDriftMs: (driftMs) =>
      set((state) => ({
        telemetry: { ...state.telemetry, driftMs },
      })),

    setTrackQueuedBy: (trackId, byName) =>
      set((state) => ({
        queuedByMap: { ...state.queuedByMap, [trackId]: byName },
      })),

    setVoteSkipState: (voteSkipTrackId, voteSkipVoters) =>
      set({ voteSkipTrackId, voteSkipVoters }),

    addLocalChatMessage: (text) => {
      const clean = text.trim();
      if (!clean) return;
      const state = get();
      const msg: PartyChatMessage = {
        id: `local-${state.memberId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        memberId: state.memberId || 'me',
        name: state.userName || 'You',
        text: clean,
        ts: Date.now(),
        kind: 'chat',
        isHost: state.isHost,
      };
      set({
        chatMessages: [...state.chatMessages.slice(-119), msg],
      });
    },

    addSystemMessage: (text) => {
      const state = get();
      const msg: PartyChatMessage = {
        id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        memberId: 'system',
        name: 'System',
        text,
        ts: Date.now(),
        kind: 'system',
      };
      set({
        chatMessages: [...state.chatMessages.slice(-119), msg],
      });
    },

    pushReaction: (reaction) => {
      set((state) => ({
        reactions: [...state.reactions.slice(-15), reaction],
      }));
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          set((state) => ({
            reactions: state.reactions.filter((r) => r.id !== reaction.id),
          }));
        }, 3200);
      }
    },

    dismissLastSession: () => {
      saveLastSession(null);
      set({ lastSession: null });
    },

    resetRoom: () =>
      set({
        activeCode: null,
        isHost: false,
        connectionStatus: 'idle',
        hostLeft: false,
        members: [],
        roomSettings: { ...DEFAULT_ROOM_SETTINGS },
        chatMessages: [],
        unreadChatCount: 0,
        reactions: [],
        voteSkipTrackId: null,
        voteSkipVoters: [],
        queuedByMap: {},
        telemetry: { rttMs: null, clockOffsetMs: 0, driftMs: 0, lastSyncAt: null },
        autoplayBlocked: false,
      }),
  };
});
