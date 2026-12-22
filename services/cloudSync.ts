import { create } from 'zustand';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  OperationType,
  handleFirestoreError,
} from '../src/firebase';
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
  const user = auth.currentUser;
  if (!user || isQuotaPaused()) return;

  const fullPath = pathSegments.join('/');
  const ref =
    pathSegments.length === 2
      ? doc(db, pathSegments[0], pathSegments[1])
      : doc(db, pathSegments[0], pathSegments[1], 'sync', pathSegments[2]);

  try {
    let exists = docExistsMap.get(fullPath);
    if (exists === undefined) {
      const snap = await getDoc(ref);
      exists = snap.exists();
      docExistsMap.set(fullPath, exists);
    }

    if (exists) {
      await updateDoc(ref, {
        ...updatableFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: user.uid,
        ...updatableFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      docExistsMap.set(fullPath, true);
    }
  } catch (err) {
    if (isQuotaError(err)) {
      tripQuotaBreaker();
      return;
    }
    try {
      handleFirestoreError(err, OperationType.WRITE, fullPath);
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
  const user = auth.currentUser;
  if (!user || suppressingLocalEvents || isQuotaPaused()) return;

  useCloudSyncStore.setState({ isSyncing: true, error: null });
  try {
    const prefs = buildLocalPrefsPayload();
    const prefsHash = stableHash(prefs);
    if (force || prefsHash !== lastHashes.prefs) {
      await upsertSyncDocument(['users', user.uid, 'prefs'], prefs);
      if (isQuotaPaused() || useCloudSyncStore.getState().error) return;
      lastHashes.prefs = prefsHash;
    }

    const cinema = buildLocalCinemaPayload();
    const cinemaHash = stableHash(cinema);
    if (force || cinemaHash !== lastHashes.cinema) {
      await upsertSyncDocument(['users', user.uid, 'cinema'], cinema);
      if (isQuotaPaused() || useCloudSyncStore.getState().error) return;
      lastHashes.cinema = cinemaHash;
    }

    const music = await buildLocalMusicPayload();
    const musicHash = stableHash(music);
    if (force || musicHash !== lastHashes.music) {
      await upsertSyncDocument(['users', user.uid, 'music'], music);
      if (isQuotaPaused() || useCloudSyncStore.getState().error) return;
      lastHashes.music = musicHash;
    }

    if (!isQuotaPaused() && !useCloudSyncStore.getState().error) {
      useCloudSyncStore.setState({ lastSyncedAt: Date.now() });
    }
  } finally {
    useCloudSyncStore.setState({ isSyncing: false });
  }
}

function schedulePush(delayMs = 15000) {
  if (!auth.currentUser || suppressingLocalEvents || isQuotaPaused()) return;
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
  lastHashes.prefs = '';
  lastHashes.cinema = '';
  lastHashes.music = '';
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
    pushTimer = null;
  }
}

function attachListeners(user: User) {
  detachListeners();

  const uid = user.uid;
  const prefsRef = doc(db, 'users', uid, 'sync', 'prefs');
  const cinemaRef = doc(db, 'users', uid, 'sync', 'cinema');
  const musicRef = doc(db, 'users', uid, 'sync', 'music');

  // 1. Prefs listener
  unsubs.push(
    onSnapshot(
      prefsRef,
      (snap) => {
        const pathKey = `users/${uid}/prefs`;
        docExistsMap.set(pathKey, snap.exists());
        if (!snap.exists()) {
          void upsertSyncDocument(['users', uid, 'prefs'], buildLocalPrefsPayload());
          return;
        }
        const remote = snap.data();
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
          handleFirestoreError(err, OperationType.GET, `users/${uid}/sync/prefs`);
        } catch {
          useCloudSyncStore.setState({ error: err.message });
        }
      }
    )
  );

  // 2. Cinema listener
  unsubs.push(
    onSnapshot(
      cinemaRef,
      (snap) => {
        const pathKey = `users/${uid}/cinema`;
        docExistsMap.set(pathKey, snap.exists());
        if (!snap.exists()) {
          void upsertSyncDocument(['users', uid, 'cinema'], buildLocalCinemaPayload());
          return;
        }
        const remote = snap.data();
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
          handleFirestoreError(err, OperationType.GET, `users/${uid}/sync/cinema`);
        } catch {
          useCloudSyncStore.setState({ error: err.message });
        }
      }
    )
  );

  // 3. Music listener
  unsubs.push(
    onSnapshot(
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
          handleFirestoreError(err, OperationType.GET, `users/${uid}/sync/music`);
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

  const onStorageMutation = () => {
    if (suppressingLocalEvents) return;
    schedulePush(15000);
  };

  const onPrefsMutation = () => {
    if (suppressingLocalEvents) return;
    setLocalPrefsUpdatedAt(Date.now());
    schedulePush(10000);
  };

  window.addEventListener('xainy_storage_update', onStorageMutation);
  window.addEventListener('xainy:settings-changed', onPrefsMutation);
  window.addEventListener('bitchord:library-updated', onStorageMutation);
  window.addEventListener('bitchord:sync-dirty', (ev: Event) => {
    const reason = (ev as CustomEvent<{ reason?: string }>)?.detail?.reason;
    if (
      reason === 'audioQuality' ||
      reason === 'autoplayRadio' ||
      reason === 'crossfade' ||
      reason === 'playbackRate' ||
      reason === 'volume'
    ) {
      onPrefsMutation();
    } else {
      onStorageMutation();
    }
  });

  onAuthStateChanged(auth, async (user) => {
    useCloudSyncStore.setState({
      user: toCloudUser(user),
      authReady: true,
      error: null,
    });

    if (user) {
      await ensureUserProfileDoc(user);
      attachListeners(user);
    } else {
      detachListeners();
    }
  });
}

export async function signInWithCloudGoogle(): Promise<void> {
  useCloudSyncStore.setState({ isSigningIn: true, error: null });
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user) {
      await ensureUserProfileDoc(cred.user);
      attachListeners(cred.user);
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
    detachListeners();
    await signOut(auth);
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
  if (!auth.currentUser) return;
  await ensureUserProfileDoc(auth.currentUser);
  await pushAllToCloud(true);
}
