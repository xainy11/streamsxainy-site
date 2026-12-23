import { create } from 'zustand';
import type { User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import {
  getWatchlist,
  getHistory,
  getProgress,
  getFavoriteChannels,
  getFavoriteSportsMatches,
  getTheme,
  getMode,
  getDefaultServer,
  getAutoplayNext,
  setTheme as setStoredTheme,
  setMode as setStoredMode,
  setDefaultServer as setStoredDefaultServer,
  setAutoplayNext as setStoredAutoplayNext,
  replaceCinemaSyncData,
} from './storage';
import {
  useMusicPlayerStore,
  replaceMusicSyncData,
} from '../src/modules/music/store/useMusicPlayerStore';
import {
  ensureSoundCloudStorageLoaded,
  getImportedSoundCloudPlaylists,
  replaceSoundCloudPlaylists,
} from '../src/modules/music/api/soundcloud';
import type { ContinueWatchingItem, IPTVChannel, TMDBResult } from '../types';
import type { MusicTrack, Playlist } from '../src/modules/music/types';

// Firebase is loaded lazily — this module is imported by UI components for the
// sync store, so a static firebase/* import would drag ~700KB into the entry
// chunk for every visitor, signed in or not.
type FirebaseBundle = {
  auth: import('firebase/auth').Auth;
  db: import('firebase/firestore').Firestore;
  googleProvider: import('firebase/auth').GoogleAuthProvider;
  OperationType: typeof import('../src/firebase').OperationType;
  handleFirestoreError: typeof import('../src/firebase').handleFirestoreError;
  onAuthStateChanged: typeof import('firebase/auth').onAuthStateChanged;
  signInWithPopup: typeof import('firebase/auth').signInWithPopup;
  signOut: typeof import('firebase/auth').signOut;
  doc: typeof import('firebase/firestore').doc;
  getDoc: typeof import('firebase/firestore').getDoc;
  setDoc: typeof import('firebase/firestore').setDoc;
  updateDoc: typeof import('firebase/firestore').updateDoc;
  onSnapshot: typeof import('firebase/firestore').onSnapshot;
  serverTimestamp: typeof import('firebase/firestore').serverTimestamp;
};

let firebasePromise: Promise<FirebaseBundle> | null = null;
const getFirebase = (): Promise<FirebaseBundle> => {
  if (!firebasePromise) {
    firebasePromise = Promise.all([
      import('../src/firebase'),
      import('firebase/auth'),
      import('firebase/firestore'),
    ]).then(([app, authMod, fs]) => ({
      auth: app.auth,
      db: app.db,
      googleProvider: app.googleProvider,
      OperationType: app.OperationType,
      handleFirestoreError: app.handleFirestoreError,
      onAuthStateChanged: authMod.onAuthStateChanged,
      signInWithPopup: authMod.signInWithPopup,
      signOut: authMod.signOut,
      doc: fs.doc,
      getDoc: fs.getDoc,
      setDoc: fs.setDoc,
      updateDoc: fs.updateDoc,
      onSnapshot: fs.onSnapshot,
      serverTimestamp: fs.serverTimestamp,
    }));
  }
  return firebasePromise;
};

const PREFS_UPDATED_KEY = 'xainy_prefs_client_updated_at';

export interface CloudSyncUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

export interface CloudSyncState {
  user: CloudSyncUser | null;
  authReady: boolean;
  isSigningIn: boolean;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  error: string | null;
}

export const useCloudSyncStore = create<CloudSyncState>(() => ({
  user: null,
  authReady: false,
  isSigningIn: false,
  isSyncing: false,
  lastSyncedAt: null,
  error: null,
}));

const toCloudUser = (u: User | null): CloudSyncUser | null => {
  if (!u) return null;
  return {
    uid: u.uid,
    displayName: u.displayName,
    email: u.email,
    photoURL: u.photoURL,
  };
};

const stripUndefined = <T extends Record<string, unknown>>(obj: T): T => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
};

const compactMedia = (item: TMDBResult): TMDBResult =>
  stripUndefined({
    id: item.id,
    title: item.title,
    name: item.name,
    poster_path: item.poster_path ?? null,
    backdrop_path: item.backdrop_path ?? null,
    overview: typeof item.overview === 'string' ? item.overview.slice(0, 200) : '',
    release_date: item.release_date,
    first_air_date: item.first_air_date,
    vote_average: Number.isFinite(item.vote_average) ? item.vote_average : 0,
    media_type: item.media_type,
    genre_ids: Array.isArray(item.genre_ids) ? item.genre_ids.slice(0, 10) : undefined,
    anilist_id: item.anilist_id,
    is_dubbed: item.is_dubbed,
  });

const compactProgress = (item: ContinueWatchingItem): ContinueWatchingItem =>
  stripUndefined({
    id: item.id,
    anilist_id: item.anilist_id,
    media_type: item.media_type,
    title: item.title || '',
    poster_path: item.poster_path ?? null,
    season: item.season,
    episode: item.episode,
    currentTime: item.currentTime,
    duration: item.duration,
    progress: Number.isFinite(item.progress) ? item.progress : 0,
    timestamp: Number.isFinite(item.timestamp) ? item.timestamp : Date.now(),
  });

const compactChannel = (ch: IPTVChannel): IPTVChannel =>
  stripUndefined({
    name: String(ch.name || 'Channel').slice(0, 120),
    url: String(ch.url || '').slice(0, 500),
    logo: typeof ch.logo === 'string' && ch.logo ? ch.logo.slice(0, 500) : undefined,
    group: typeof ch.group === 'string' && ch.group ? ch.group.slice(0, 120) : undefined,
  });

const compactTrack = (t: MusicTrack): MusicTrack =>
  stripUndefined({
    id: String(t.id),
    title: String(t.title || '').slice(0, 160),
    artist: String(t.artist || '').slice(0, 160),
    album: String(t.album || '').slice(0, 160),
    albumId: t.albumId,
    artistId: t.artistId,
    artwork: typeof t.artwork === 'string' ? t.artwork.slice(0, 500) : '',
    duration: Number.isFinite(t.duration) ? t.duration : 0,
    youtubeId: t.youtubeId,
    soundcloudUrl: t.soundcloudUrl,
    soundcloudArtistId: t.soundcloudArtistId,
    soundcloudArtistUrl: t.soundcloudArtistUrl,
    soundcloudPlaylistId: t.soundcloudPlaylistId,
    source: t.source,
  });

const compactPlaylist = (pl: Playlist): Playlist =>
  stripUndefined({
    id: String(pl.id),
    title: String(pl.title || 'Playlist').slice(0, 140),
    subtitle: String(pl.subtitle || '').slice(0, 140),
    curator: pl.curator ? String(pl.curator).slice(0, 100) : undefined,
    artwork: typeof pl.artwork === 'string' ? pl.artwork.slice(0, 500) : '',
    trackCount: Number.isFinite(pl.trackCount) ? pl.trackCount : (pl.tracks?.length || 0),
    tracks: Array.isArray(pl.tracks) ? pl.tracks.slice(0, 100).map(compactTrack) : [],
    addedAt: typeof pl.addedAt === 'number' ? pl.addedAt : undefined,
    description: pl.description ? String(pl.description).slice(0, 300) : undefined,
  });

const getLocalPrefsUpdatedAt = (): number => {
  try {
    const v = Number(localStorage.getItem(PREFS_UPDATED_KEY));
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
};

const setLocalPrefsUpdatedAt = (ts: number) => {
  try {
    localStorage.setItem(PREFS_UPDATED_KEY, String(ts));
  } catch {}
};

// Merge helpers
const mergeUniqueById = <T extends { id: number | string }>(
  local: T[],
  remote: T[],
  limit: number
): T[] => {
  const seen = new Set<string | number>();
  const merged: T[] = [];
  for (const item of [...local, ...remote]) {
    if (!item || item.id === undefined || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
    if (merged.length >= limit) break;
  }
  return merged;
};

const mergeProgressLists = (
  local: ContinueWatchingItem[],
  remote: ContinueWatchingItem[]
): ContinueWatchingItem[] => {
  const map = new Map<number, ContinueWatchingItem>();
  for (const item of [...local, ...remote]) {
    if (!item || typeof item.id !== 'number') continue;
    const prev = map.get(item.id);
    if (!prev || (item.timestamp || 0) > (prev.timestamp || 0)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(0, 25);
};

const mergeChannels = (local: IPTVChannel[], remote: IPTVChannel[]): IPTVChannel[] => {
  const seen = new Set<string>();
  const out: IPTVChannel[] = [];
  for (const ch of [...local, ...remote]) {
    if (!ch || !ch.url || seen.has(ch.url)) continue;
    seen.add(ch.url);
    out.push(ch);
    if (out.length >= 100) break;
  }
  return out;
};

const mergeStringUnion = (local: string[], remote: string[], limit: number): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of [...local, ...remote]) {
    if (typeof s !== 'string' || !s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
};

const mergePlaylists = (local: Playlist[], remote: Playlist[]): Playlist[] => {
  const map = new Map<string, Playlist>();
  for (const pl of remote) {
    if (pl && pl.id) map.set(pl.id, pl);
  }
  for (const pl of local) {
    if (pl && pl.id) {
      const existing = map.get(pl.id);
      if (!existing || (pl.tracks?.length || 0) >= (existing.tracks?.length || 0)) {
        map.set(pl.id, pl);
      }
    }
  }
  return Array.from(map.values())
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
    .slice(0, 30);
};

// Runtime controller state
let initialized = false;
let unsubs: Unsubscribe[] = [];
let pushTimer: number | null = null;
let suppressingLocalEvents = false;
const docExistsMap = new Map<string, boolean>();
const lastHashes = {
  prefs: '',
  cinema: '',
  music: '',
};

// clientUpdatedAt of the last write we made per doc — used to recognise our
// own onSnapshot echo and skip the expensive local-payload rebuild + merge.
const lastWriteClientTs = new Map<string, number>();

// Which sync docs have pending local changes. A progress save shouldn't force
// a rebuild+stringify of the (potentially huge) music playlist payload.
const dirtySyncDocs = { prefs: false, cinema: false, music: false };

const CINEMA_SYNC_KEYS = new Set([
  'xainy_watchlist',
  'xainy_history',
  'xainy_progress',
  'xainy_tv_favorites',
  'xainy_sports_favorites',
]);
const PREFS_SYNC_KEYS = new Set([
  'xainy_theme',
  'xainy_mode',
  'xainy_default_server',
  'xainy_autoplay_next',
]);
const PREFS_SYNC_REASONS = new Set([
  'audioQuality',
  'autoplayRadio',
  'crossfade',
  'playbackRate',
  'volume',
]);
const MUSIC_SYNC_REASONS = new Set(['likes', 'recent']);

const QUOTA_COOLDOWN_KEY = 'xainy_firestore_quota_until';
const PROFILE_HASH_KEY = 'xainy_cloud_profile_hash';
const QUOTA_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours pause on quota-exhausted

const isQuotaPaused = (): boolean => {
  try {
    const until = Number(localStorage.getItem(QUOTA_COOLDOWN_KEY) || '0');
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
};

const isQuotaError = (err: unknown): boolean => {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return code === 'resource-exhausted' || /quota limit exceeded|resource-exhausted/i.test(msg);
};

const tripQuotaBreaker = () => {
  try {
    localStorage.setItem(QUOTA_COOLDOWN_KEY, String(Date.now() + QUOTA_COOLDOWN_MS));
  } catch {}
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
    pushTimer = null;
  }
  useCloudSyncStore.setState({
    isSyncing: false,
    error: 'Cloud sync paused — daily Firestore free quota reached. Everything stays saved locally.',
  });
};

const buildLocalPrefsPayload = () => {
  const music = useMusicPlayerStore.getState();
  const modeVal = getMode();
  const audioQual = music.audioQuality;
  const rate = Number.isFinite(music.playbackRate)
    ? Math.min(2, Math.max(0.25, music.playbackRate))
    : 1;
  const vol = Number.isFinite(music.volume) ? Math.min(1, Math.max(0, music.volume)) : 0.85;
  return {
    theme: String(getTheme() || 'amber').slice(0, 32),
    mode: modeVal === 'light' ? ('light' as const) : ('dark' as const),
    defaultServer: String(getDefaultServer() || 'ishowstream').slice(0, 64),
    autoplayNext: Boolean(getAutoplayNext()),
    audioQuality: (audioQual === 'auto' || audioQual === 'high' ? audioQual : 'lossless') as
      | 'auto'
      | 'high'
      | 'lossless',
    autoplayRadio: Boolean(music.autoplayRadio),
    crossfade: Boolean(music.crossfade),
    playbackRate: rate,
    volume: vol,
    clientUpdatedAt: getLocalPrefsUpdatedAt() || Date.now(),
  };
};

const buildLocalCinemaPayload = () => ({
  watchlist: getWatchlist().slice(0, 150).map(compactMedia),
  progress: getProgress().slice(0, 25).map(compactProgress),
  history: getHistory().slice(0, 20).map(compactMedia),
  tvFavorites: getFavoriteChannels().slice(0, 100).map(compactChannel),
  sportsFavorites: getFavoriteSportsMatches().slice(0, 100),
  clientUpdatedAt: Date.now(),
});

const buildLocalMusicPayload = async () => {
  await ensureSoundCloudStorageLoaded();
  const music = useMusicPlayerStore.getState();
  return {
    likedTrackIds: music.likedTrackIds.slice(0, 500),
    recentlyPlayed: music.recentlyPlayed.slice(0, 40).map(compactTrack),
    soundcloudPlaylists: getImportedSoundCloudPlaylists().slice(0, 30).map(compactPlaylist),
    clientUpdatedAt: Date.now(),
  };
};

const stableHash = (obj: Record<string, unknown>, excludeKey = 'clientUpdatedAt') => {
  const clone: Record<string, unknown> = {};
  for (const k of Object.keys(obj).sort()) {
    if (k === excludeKey) continue;
    clone[k] = obj[k];
  }
  return JSON.stringify(clone);
};

async function upsertSyncDocument(
  pathSegments: [string, string, string] | [string, string],
  updatableFields: Record<string, unknown>
): Promise<void> {
  const fb = await getFirebase();
  const user = fb.auth.currentUser;
  if (!user || isQuotaPaused()) return;

  const fullPath = pathSegments.join('/');
  const ref =
    pathSegments.length === 2
      ? fb.doc(fb.db, pathSegments[0], pathSegments[1])
      : fb.doc(fb.db, pathSegments[0], pathSegments[1], 'sync', pathSegments[2]);

  try {
    let exists = docExistsMap.get(fullPath);
    if (exists === undefined) {
      const snap = await fb.getDoc(ref);
      exists = snap.exists();
      docExistsMap.set(fullPath, exists);
    }

    const clientTs = updatableFields.clientUpdatedAt;
    if (exists) {
      await fb.updateDoc(ref, {
        ...updatableFields,
        updatedAt: fb.serverTimestamp(),
      });
    } else {
      await fb.setDoc(ref, {
        ownerId: user.uid,
        ...updatableFields,
        createdAt: fb.serverTimestamp(),
        updatedAt: fb.serverTimestamp(),
      });
      docExistsMap.set(fullPath, true);
    }
    // Remember the clientUpdatedAt we wrote so our own snapshot echo can be
    // recognised and skipped instead of triggering a full merge/rebuild.
    if (typeof clientTs === 'number') lastWriteClientTs.set(fullPath, clientTs);
  } catch (err) {
    if (isQuotaError(err)) {
      tripQuotaBreaker();
      return;
    }
    try {
      fb.handleFirestoreError(err, fb.OperationType.WRITE, fullPath);
    } catch {
      const msg = err instanceof Error ? err.message : 'Cloud sync write failed.';
      useCloudSyncStore.setState({ error: msg });
    }
  }
}

async function ensureUserProfileDoc(user: User): Promise<void> {
  if (!user.email || isQuotaPaused()) return;
  const fields: Record<string, unknown> = {
    email: user.email,
  };
  if (user.displayName) fields.displayName = user.displayName.slice(0, 120);
  if (user.photoURL) fields.photoURL = user.photoURL.slice(0, 1000);
  const hash = JSON.stringify({ uid: user.uid, ...fields });
  try {
    if (localStorage.getItem(PROFILE_HASH_KEY) === hash) return;
  } catch {}
  await upsertSyncDocument(['users', user.uid], fields);
  if (!isQuotaPaused()) {
    try {
      localStorage.setItem(PROFILE_HASH_KEY, hash);
    } catch {}
  }
}

async function pushAllToCloud(force = false): Promise<void> {
  const fb = await getFirebase();
  const user = fb.auth.currentUser;
  if (!user || suppressingLocalEvents || isQuotaPaused()) return;

  useCloudSyncStore.setState({ isSyncing: true, error: null });
  try {
    if (force || dirtySyncDocs.prefs) {
      const prefs = buildLocalPrefsPayload();
      const prefsHash = stableHash(prefs);
      if (force || prefsHash !== lastHashes.prefs) {
        await upsertSyncDocument(['users', user.uid, 'prefs'], prefs);
        if (isQuotaPaused() || useCloudSyncStore.getState().error) return;
        lastHashes.prefs = prefsHash;
      }
      dirtySyncDocs.prefs = false;
    }

    if (force || dirtySyncDocs.cinema) {
      const cinema = buildLocalCinemaPayload();
      const cinemaHash = stableHash(cinema);
      if (force || cinemaHash !== lastHashes.cinema) {
        await upsertSyncDocument(['users', user.uid, 'cinema'], cinema);
        if (isQuotaPaused() || useCloudSyncStore.getState().error) return;
        lastHashes.cinema = cinemaHash;
      }
      dirtySyncDocs.cinema = false;
    }

    if (force || dirtySyncDocs.music) {
      const music = await buildLocalMusicPayload();
      const musicHash = stableHash(music);
      if (force || musicHash !== lastHashes.music) {
        await upsertSyncDocument(['users', user.uid, 'music'], music);
        if (isQuotaPaused() || useCloudSyncStore.getState().error) return;
        lastHashes.music = musicHash;
      }
      dirtySyncDocs.music = false;
    }

    if (!isQuotaPaused() && !useCloudSyncStore.getState().error) {
      useCloudSyncStore.setState({ lastSyncedAt: Date.now() });
    }
  } finally {
    useCloudSyncStore.setState({ isSyncing: false });
  }
}

// Mirrors auth.currentUser without needing the Firebase bundle loaded.
let signedInUid: string | null = null;

/**
 * Detects a persisted Firebase Auth session WITHOUT loading the SDK — checks
 * localStorage (legacy persistence) and the default IndexedDB store. Lets us
 * skip downloading ~700KB of Firebase for the majority of visitors who have
 * never signed in.
 */
const hasFirebaseAuthSession = (): Promise<boolean> => {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('firebase:authUser:')) return Promise.resolve(true);
    }
  } catch {}
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('firebaseLocalStorageDb');
      req.onupgradeneeded = () => {
        try { req.transaction?.abort(); } catch {}
      };
      req.onerror = () => resolve(false);
      req.onsuccess = () => {
        const idb = req.result;
        try {
          if (!idb.objectStoreNames.contains('firebaseLocalStorage')) {
            resolve(false);
            return;
          }
          const tx = idb.transaction('firebaseLocalStorage', 'readonly');
          const keysReq = tx.objectStore('firebaseLocalStorage').getAllKeys();
          keysReq.onsuccess = () => {
            const keys = keysReq.result || [];
            resolve(keys.some((k) => typeof k === 'string' && k.startsWith('firebase:authUser:')));
          };
          keysReq.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      };
    } catch {
      resolve(false);
    }
  });
};

function schedulePush(delayMs = 15000) {
  if (!signedInUid || suppressingLocalEvents || isQuotaPaused()) return;
  if (pushTimer !== null) window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    void pushAllToCloud(false);
  }, delayMs);
}

function detachListeners() {
  for (const unsub of unsubs) {
    try {
      unsub();
    } catch {}
  }
  unsubs = [];
  docExistsMap.clear();
  lastWriteClientTs.clear();
  lastHashes.prefs = '';
  lastHashes.cinema = '';
  lastHashes.music = '';
  dirtySyncDocs.prefs = dirtySyncDocs.cinema = dirtySyncDocs.music = false;
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
    pushTimer = null;
  }
}

async function attachListeners(user: User) {
  const fb = await getFirebase();
  detachListeners();

  const uid = user.uid;
  const prefsRef = fb.doc(fb.db, 'users', uid, 'sync', 'prefs');
  const cinemaRef = fb.doc(fb.db, 'users', uid, 'sync', 'cinema');
  const musicRef = fb.doc(fb.db, 'users', uid, 'sync', 'music');

  // 1. Prefs listener
  unsubs.push(
    fb.onSnapshot(
      prefsRef,
      (snap) => {
        const pathKey = `users/${uid}/prefs`;
        docExistsMap.set(pathKey, snap.exists());
        if (!snap.exists()) {
          void upsertSyncDocument(['users', uid, 'prefs'], buildLocalPrefsPayload());
          return;
        }
        const remote = snap.data();
        // Own write echo — skip the merge entirely.
        if (remote.clientUpdatedAt === lastWriteClientTs.get(pathKey)) return;
        const remoteTs = typeof remote.clientUpdatedAt === 'number' ? remote.clientUpdatedAt : 0;
        const localTs = getLocalPrefsUpdatedAt();
        if (remoteTs > localTs) {
          suppressingLocalEvents = true;
          try {
            if (typeof remote.theme === 'string') setStoredTheme(remote.theme);
            if (remote.mode === 'dark' || remote.mode === 'light') {
              setStoredMode(remote.mode);
              document.documentElement.setAttribute('data-theme', remote.mode);
            }
            if (typeof remote.defaultServer === 'string') {
              setStoredDefaultServer(remote.defaultServer);
            }
            if (typeof remote.autoplayNext === 'boolean') {
              setStoredAutoplayNext(remote.autoplayNext);
            }
            window.dispatchEvent(new Event('xainy:settings-changed'));
            replaceMusicSyncData({
              audioQuality: remote.audioQuality,
              autoplayRadio: remote.autoplayRadio,
              crossfade: remote.crossfade,
              playbackRate: remote.playbackRate,
              volume: remote.volume,
            });
            setLocalPrefsUpdatedAt(remoteTs);
            lastHashes.prefs = stableHash(buildLocalPrefsPayload());
            useCloudSyncStore.setState({ lastSyncedAt: Date.now(), error: null });
          } finally {
            suppressingLocalEvents = false;
          }
        } else {
          lastHashes.prefs = stableHash(remote);
        }
      },
      (err) => {
        if (isQuotaError(err)) {
          tripQuotaBreaker();
          return;
        }
        try {
          fb.handleFirestoreError(err, fb.OperationType.GET, `users/${uid}/sync/prefs`);
        } catch {
          useCloudSyncStore.setState({ error: err.message });
        }
      }
    )
  );

  // 2. Cinema listener
  unsubs.push(
    fb.onSnapshot(
      cinemaRef,
      (snap) => {
        const pathKey = `users/${uid}/cinema`;
        docExistsMap.set(pathKey, snap.exists());
        if (!snap.exists()) {
          void upsertSyncDocument(['users', uid, 'cinema'], buildLocalCinemaPayload());
          return;
        }
        const remote = snap.data();
        // Own write echo — skip rebuilding/merging the local payload.
        if (remote.clientUpdatedAt === lastWriteClientTs.get(pathKey)) return;
        const local = buildLocalCinemaPayload();

        const mergedWatchlist = mergeUniqueById(
          local.watchlist,
          Array.isArray(remote.watchlist) ? (remote.watchlist as TMDBResult[]).map(compactMedia) : [],
          150
        );
        const mergedProgress = mergeProgressLists(
          local.progress,
          Array.isArray(remote.progress) ? (remote.progress as ContinueWatchingItem[]).map(compactProgress) : []
        );
        const mergedHistory = mergeUniqueById(
          local.history,
          Array.isArray(remote.history) ? (remote.history as TMDBResult[]).map(compactMedia) : [],
          20
        );
        const mergedTvFavs = mergeChannels(
          local.tvFavorites,
          Array.isArray(remote.tvFavorites) ? (remote.tvFavorites as IPTVChannel[]).map(compactChannel) : []
        );
        const mergedSportsFavs = mergeStringUnion(
          local.sportsFavorites,
          Array.isArray(remote.sportsFavorites) ? (remote.sportsFavorites as string[]) : [],
          100
        );

        const mergedPayload = {
          watchlist: mergedWatchlist,
          progress: mergedProgress,
          history: mergedHistory,
          tvFavorites: mergedTvFavs,
          sportsFavorites: mergedSportsFavs,
        };
        const mergedHash = stableHash(mergedPayload);
        const localHash = stableHash(local);
        const remoteHash = stableHash(remote);

        if (mergedHash !== localHash) {
          suppressingLocalEvents = true;
          try {
            replaceCinemaSyncData(mergedPayload);
          } finally {
            suppressingLocalEvents = false;
          }
        }

        lastHashes.cinema = mergedHash;
        if (mergedHash !== remoteHash) {
          void upsertSyncDocument(['users', uid, 'cinema'], {
            ...mergedPayload,
            clientUpdatedAt: Date.now(),
          });
        }
        useCloudSyncStore.setState({ lastSyncedAt: Date.now(), error: null });
      },
      (err) => {
        if (isQuotaError(err)) {
          tripQuotaBreaker();
          return;
        }
        try {
          fb.handleFirestoreError(err, fb.OperationType.GET, `users/${uid}/sync/cinema`);
        } catch {
          useCloudSyncStore.setState({ error: err.message });
        }
      }
    )
  );

  // 3. Music listener
  unsubs.push(
    fb.onSnapshot(
      musicRef,
      async (snap) => {
        const pathKey = `users/${uid}/music`;
        docExistsMap.set(pathKey, snap.exists());
        if (!snap.exists()) {
          const localMusic = await buildLocalMusicPayload();
          await upsertSyncDocument(['users', uid, 'music'], localMusic);
          return;
        }
        const remote = snap.data();
        // Own write echo — skip rebuilding/merging the local payload.
        if (remote.clientUpdatedAt === lastWriteClientTs.get(pathKey)) return;
        const local = await buildLocalMusicPayload();

        const mergedLikes = mergeStringUnion(
          local.likedTrackIds,
          Array.isArray(remote.likedTrackIds) ? (remote.likedTrackIds as string[]) : [],
          500
        );
        const mergedRecent = mergeUniqueById(
          local.recentlyPlayed,
          Array.isArray(remote.recentlyPlayed) ? (remote.recentlyPlayed as MusicTrack[]).map(compactTrack) : [],
          40
        );
        const mergedPlaylists = mergePlaylists(
          local.soundcloudPlaylists,
          Array.isArray(remote.soundcloudPlaylists)
            ? (remote.soundcloudPlaylists as Playlist[]).map(compactPlaylist)
            : []
        );

        const mergedPayload = {
          likedTrackIds: mergedLikes,
          recentlyPlayed: mergedRecent,
          soundcloudPlaylists: mergedPlaylists,
        };
        const mergedHash = stableHash(mergedPayload);
        const localHash = stableHash(local);
        const remoteHash = stableHash(remote);

        if (mergedHash !== localHash) {
          suppressingLocalEvents = true;
          try {
            replaceMusicSyncData({
              likedTrackIds: mergedLikes,
              recentlyPlayed: mergedRecent,
            });
            await replaceSoundCloudPlaylists(mergedPlaylists);
          } finally {
            suppressingLocalEvents = false;
          }
        }

        lastHashes.music = mergedHash;
        if (mergedHash !== remoteHash) {
          await upsertSyncDocument(['users', uid, 'music'], {
            ...mergedPayload,
            clientUpdatedAt: Date.now(),
          });
        }
        useCloudSyncStore.setState({ lastSyncedAt: Date.now(), error: null });
      },
      (err) => {
        if (isQuotaError(err)) {
          tripQuotaBreaker();
          return;
        }
        try {
          fb.handleFirestoreError(err, fb.OperationType.GET, `users/${uid}/sync/music`);
        } catch {
          useCloudSyncStore.setState({ error: err.message });
        }
      }
    )
  );
}

export function initCloudSync(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const onStorageMutation = (ev: Event) => {
    if (suppressingLocalEvents) return;
    const key = (ev as CustomEvent<{ key?: string }>)?.detail?.key;
    if (key && CINEMA_SYNC_KEYS.has(key)) {
      dirtySyncDocs.cinema = true;
    } else if (key && PREFS_SYNC_KEYS.has(key)) {
      dirtySyncDocs.prefs = true;
    } else {
      // Unknown/unmapped key — mark everything dirty to stay safe.
      dirtySyncDocs.prefs = dirtySyncDocs.cinema = dirtySyncDocs.music = true;
    }
    schedulePush(15000);
  };

  const onMusicMutation = () => {
    if (suppressingLocalEvents) return;
    dirtySyncDocs.music = true;
    schedulePush(15000);
  };

  const onPrefsMutation = () => {
    if (suppressingLocalEvents) return;
    setLocalPrefsUpdatedAt(Date.now());
    dirtySyncDocs.prefs = true;
    schedulePush(10000);
  };

  window.addEventListener('xainy_storage_update', onStorageMutation);
  window.addEventListener('xainy:settings-changed', onPrefsMutation);
  window.addEventListener('bitchord:library-updated', onMusicMutation);
  window.addEventListener('bitchord:sync-dirty', (ev: Event) => {
    const reason = (ev as CustomEvent<{ reason?: string }>)?.detail?.reason;
    if (reason && PREFS_SYNC_REASONS.has(reason)) {
      onPrefsMutation();
    } else if (reason && MUSIC_SYNC_REASONS.has(reason)) {
      onMusicMutation();
    } else {
      dirtySyncDocs.prefs = dirtySyncDocs.cinema = dirtySyncDocs.music = true;
      schedulePush(15000);
    }
  });

  // Only pay the Firebase download when a persisted session actually exists.
  // Mid-session sign-ins go through signInWithCloudGoogle, which loads it on demand.
  void hasFirebaseAuthSession()
    .then((hasSession) => {
      if (!hasSession) return null;
      return getFirebase();
    })
    .then((fb) => {
      if (!fb) return;
      fb.onAuthStateChanged(fb.auth, async (user) => {
        signedInUid = user?.uid ?? null;
        useCloudSyncStore.setState({
          user: toCloudUser(user),
          authReady: true,
          error: null,
        });

        if (user) {
          await ensureUserProfileDoc(user);
          void attachListeners(user);
        } else {
          detachListeners();
        }
      });
    })
    .catch(() => {});
}

export async function signInWithCloudGoogle(): Promise<void> {
  useCloudSyncStore.setState({ isSigningIn: true, error: null });
  try {
    const fb = await getFirebase();
    const cred = await fb.signInWithPopup(fb.auth, fb.googleProvider);
    if (cred.user) {
      signedInUid = cred.user.uid;
      await ensureUserProfileDoc(cred.user);
      await attachListeners(cred.user);
      dirtySyncDocs.prefs = dirtySyncDocs.cinema = dirtySyncDocs.music = true;
      await pushAllToCloud(false);
    }
  } catch (err: any) {
    const code = err?.code || '';
    const msg =
      code === 'auth/popup-closed-by-user'
        ? 'Sign-in cancelled.'
        : code === 'auth/popup-blocked'
          ? 'Pop-up was blocked — allow pop-ups and try again.'
          : err?.message || 'Google sign-in failed.';
    useCloudSyncStore.setState({ error: msg });
  } finally {
    useCloudSyncStore.setState({ isSigningIn: false });
  }
}

export async function signOutCloud(): Promise<void> {
  try {
    const fb = await getFirebase();
    detachListeners();
    signedInUid = null;
    await fb.signOut(fb.auth);
    useCloudSyncStore.setState({
      user: null,
      lastSyncedAt: null,
      error: null,
    });
  } catch (err: any) {
    useCloudSyncStore.setState({ error: err?.message || 'Sign out failed.' });
  }
}

export async function syncNow(): Promise<void> {
  const fb = await getFirebase();
  const user = fb.auth.currentUser;
  if (!user) return;
  await ensureUserProfileDoc(user);
  await pushAllToCloud(true);
}
