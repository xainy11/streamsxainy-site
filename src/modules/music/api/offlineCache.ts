import { create } from 'zustand';
import type { MusicTrack } from '../types';
import { tryHiresStream } from './hiresStream';
import { resolveStreamUrl } from './innertube';
import { resolveSoundCloudStream } from './soundcloud';
import { getAudiusAudioStream } from './audiusStream';
import { extensionBridge } from '../extension/bridge';
import { useMusicPlayerStore } from '../store/useMusicPlayerStore';

const DB_NAME = 'streamhub_offline_audio_v1';
const DB_VERSION = 1;
const STORE_TRACKS = 'tracks';
const STORE_BLOBS = 'blobs';

export interface OfflineCachedTrackEntry {
  id: string;
  track: MusicTrack;
  mimeType: string;
  sizeBytes: number;
  qualityLabel: string;
  cachedAt: number;
}

export interface OfflineCacheState {
  ready: boolean;
  entries: OfflineCachedTrackEntry[];
  cachedIds: Record<string, true>;
  downloadingIds: Record<string, true>;
  errorById: Record<string, string>;
  totalBytes: number;
  isOnline: boolean;
}

export const useOfflineCacheStore = create<OfflineCacheState>(() => ({
  ready: false,
  entries: [],
  cachedIds: {},
  downloadingIds: {},
  errorById: {},
  totalBytes: 0,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
}));

const objectUrlCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase> | null = null;
let initialized = false;

function openOfflineDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is unavailable in this browser.'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_TRACKS)) {
          db.createObjectStore(STORE_TRACKS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open offline audio store.'));
    });
  }
  return dbPromise;
}

function syncStoreEntries(entries: OfflineCachedTrackEntry[]) {
  const sorted = [...entries].sort((a, b) => b.cachedAt - a.cachedAt);
  const cachedIds: Record<string, true> = {};
  let totalBytes = 0;
  for (const e of sorted) {
    cachedIds[e.id] = true;
    totalBytes += e.sizeBytes || 0;
  }
  useOfflineCacheStore.setState({
    ready: true,
    entries: sorted,
    cachedIds,
    totalBytes,
  });
}

export async function initOfflineCache(): Promise<void> {
  if (initialized) return;
  initialized = true;

  if (typeof window !== 'undefined') {
    const updateOnline = () => {
      useOfflineCacheStore.setState({ isOnline: navigator.onLine });
    };
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
  }

  try {
    const db = await openOfflineDb();
    const entries = await new Promise<OfflineCachedTrackEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_TRACKS, 'readonly');
      const req = tx.objectStore(STORE_TRACKS).getAll();
      req.onsuccess = () => resolve((req.result as OfflineCachedTrackEntry[]) || []);
      req.onerror = () => reject(req.error);
    });
    syncStoreEntries(entries);
  } catch {
    useOfflineCacheStore.setState({ ready: true });
  }
}

export function isTrackOfflineCached(trackId?: string | null): boolean {
  if (!trackId) return false;
  return Boolean(useOfflineCacheStore.getState().cachedIds[trackId]);
}

export async function getCachedAudioUrl(
  trackId: string
): Promise<{ url: string; entry: OfflineCachedTrackEntry } | null> {
  if (!trackId) return null;
  await initOfflineCache();

  try {
    const db = await openOfflineDb();
    const result = await new Promise<{ blob?: Blob; entry?: OfflineCachedTrackEntry }>((resolve) => {
      const tx = db.transaction([STORE_BLOBS, STORE_TRACKS], 'readonly');
      let blob: Blob | undefined;
      let entry: OfflineCachedTrackEntry | undefined;
      const blobReq = tx.objectStore(STORE_BLOBS).get(trackId);
      const trackReq = tx.objectStore(STORE_TRACKS).get(trackId);
      blobReq.onsuccess = () => { blob = blobReq.result as Blob | undefined; };
      trackReq.onsuccess = () => { entry = trackReq.result as OfflineCachedTrackEntry | undefined; };
      tx.oncomplete = () => resolve({ blob, entry });
      tx.onerror = () => resolve({});
    });

    if (!result.blob || !result.entry) return null;

    let objectUrl = objectUrlCache.get(trackId);
    if (!objectUrl) {
      objectUrl = URL.createObjectURL(result.blob);
      objectUrlCache.set(trackId, objectUrl);
    }
    return { url: objectUrl, entry: result.entry };
  } catch {
    return null;
  }
}

const isManifestUrl = (url: string) => /\.(m3u8|mpd)(\?|$)/i.test(url);

async function fetchAudioBlobWithFallback(url: string): Promise<Blob> {
  const tryFetch = async (fn: (u: string) => Promise<Response>): Promise<Blob> => {
    const res = await fn(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      contentType.includes('text/html') ||
      contentType.includes('application/json') ||
      contentType.includes('mpegurl') ||
      contentType.includes('dash+xml')
    ) {
      throw new Error(`Stream is not a progressive audio file (${contentType || 'manifest'})`);
    }
    const blob = await res.blob();
    if (!blob || blob.size < 4096) {
      throw new Error('Downloaded audio payload was empty or incomplete.');
    }
    return blob;
  };

  try {
    return await tryFetch((u) => fetch(u));
  } catch (directErr) {
    if (extensionBridge.getStatus().available && /^https?:\/\//i.test(url)) {
      return await tryFetch((u) => extensionBridge.proxyFetch(u));
    }
    throw directErr;
  }
}

async function resolveCacheableAudioSource(
  track: MusicTrack
): Promise<{ url: string; qualityLabel: string }> {
  if (track.isLive) {
    throw new Error('Live radio streams cannot be saved offline.');
  }

  // 1. SoundCloud exclusive tracks
  if (track.source === 'soundcloud' || track.soundcloudUrl) {
    const sc = await resolveSoundCloudStream(track);
    if (sc.isHls || isManifestUrl(sc.streamUrl)) {
      throw new Error('This SoundCloud track uses segmented HLS and cannot be saved offline.');
    }
    return { url: sc.streamUrl, qualityLabel: 'SoundCloud · Offline' };
  }

  // 2. Hi-Res / Lossless / High progressive stream
  const qualityPref = useMusicPlayerStore.getState().audioQuality;
  if (track.title && track.artist) {
    const tier = qualityPref === 'lossless' ? 'lossless' : 'high';
    const hires = await tryHiresStream(track.title, track.artist, track.duration, tier);
    if (hires?.url && !isManifestUrl(hires.url)) {
      const m = hires.meta;
      const isFlac = m.codec === 'flac' || m.container === 'flac';
      const label = isFlac
        ? `Offline FLAC${m.provider ? ` · ${m.provider}` : ''}`
        : `Offline ${m.quality || 'Hi-Res'}${m.provider ? ` · ${m.provider}` : ''}`;
      return { url: hires.url, qualityLabel: label };
    }
  }

  // 3. Direct InnerTube / /api/stream URL (reject segmented DASH manifests)
  try {
    const resolved = await resolveStreamUrl(track);
    if (
      resolved?.url &&
      !resolved.isDash &&
      !isManifestUrl(resolved.url) &&
      (resolved.url.startsWith('http') || resolved.url.startsWith('/'))
    ) {
      return { url: resolved.url, qualityLabel: 'Offline · YouTube Audio' };
    }
  } catch {}

  // 4. Audius progressive 320kbps MP3
  if (track.title && track.artist) {
    const audius = await getAudiusAudioStream(track.title, track.artist);
    if (audius && !isManifestUrl(audius)) {
      return { url: audius, qualityLabel: 'Offline · Audius 320kbps' };
    }
  }

  // 5. Progressive track.audioUrl if present
  if (track.audioUrl && !track.isDash && !isManifestUrl(track.audioUrl)) {
    return { url: track.audioUrl, qualityLabel: 'Offline · Direct Audio' };
  }

  throw new Error('No progressive downloadable stream found for this track.');
}

const compactTrackForCache = (t: MusicTrack): MusicTrack => ({
  id: t.id,
  title: t.title,
  artist: t.artist,
  album: t.album || '',
  albumId: t.albumId,
  artistId: t.artistId,
  artwork: t.artwork || '',
  duration: Number.isFinite(t.duration) ? t.duration : 0,
  youtubeId: t.youtubeId,
  soundcloudUrl: t.soundcloudUrl,
  soundcloudArtistId: t.soundcloudArtistId,
  soundcloudArtistUrl: t.soundcloudArtistUrl,
  soundcloudPlaylistId: t.soundcloudPlaylistId,
  source: t.source,
});

export async function cacheTrackOffline(track: MusicTrack): Promise<OfflineCachedTrackEntry> {
  await initOfflineCache();
  const state = useOfflineCacheStore.getState();
  const existing = state.entries.find((e) => e.id === track.id);
  if (existing) return existing;

  useOfflineCacheStore.setState((s) => {
    const nextErr = { ...s.errorById };
    delete nextErr[track.id];
    return {
      downloadingIds: { ...s.downloadingIds, [track.id]: true },
      errorById: nextErr,
    };
  });

  try {
    const { url, qualityLabel } = await resolveCacheableAudioSource(track);
    const blob = await fetchAudioBlobWithFallback(url);

    const entry: OfflineCachedTrackEntry = {
      id: track.id,
      track: compactTrackForCache(track),
      mimeType: blob.type || 'audio/mpeg',
      sizeBytes: blob.size,
      qualityLabel,
      cachedAt: Date.now(),
    };

    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TRACKS, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_TRACKS).put(entry);
      tx.objectStore(STORE_BLOBS).put(blob, track.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to store offline track.'));
      tx.onabort = () => reject(tx.error || new Error('Offline audio write aborted.'));
    });

    const cur = useOfflineCacheStore.getState().entries.filter((e) => e.id !== track.id);
    syncStoreEntries([entry, ...cur]);
    return entry;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Offline download failed.';
    useOfflineCacheStore.setState((s) => ({
      errorById: { ...s.errorById, [track.id]: message },
    }));
    throw err;
  } finally {
    useOfflineCacheStore.setState((s) => {
      const next = { ...s.downloadingIds };
      delete next[track.id];
      return { downloadingIds: next };
    });
  }
}

export async function removeOfflineTrack(trackId: string): Promise<void> {
  await initOfflineCache();
  const oldUrl = objectUrlCache.get(trackId);
  if (oldUrl) {
    URL.revokeObjectURL(oldUrl);
    objectUrlCache.delete(trackId);
  }

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TRACKS, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_TRACKS).delete(trackId);
      tx.objectStore(STORE_BLOBS).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    const next = useOfflineCacheStore.getState().entries.filter((e) => e.id !== trackId);
    syncStoreEntries(next);
  }
}

export async function clearAllOfflineTracks(): Promise<void> {
  await initOfflineCache();
  for (const url of objectUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  objectUrlCache.clear();

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TRACKS, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_TRACKS).clear();
      tx.objectStore(STORE_BLOBS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    syncStoreEntries([]);
  }
}

export async function cachePlaylistOffline(
  tracks: MusicTrack[],
  onProgress?: (done: number, total: number, failed: number) => void
): Promise<{ cached: number; skipped: number; failed: number }> {
  await initOfflineCache();
  const eligible = tracks.filter((t) => t && t.id && !t.isLive);
  const total = eligible.length;
  let cached = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < eligible.length; i++) {
    const t = eligible[i];
    if (isTrackOfflineCached(t.id)) {
      skipped++;
      onProgress?.(i + 1, total, failed);
      continue;
    }
    try {
      await cacheTrackOffline(t);
      cached++;
    } catch {
      failed++;
    }
    onProgress?.(i + 1, total, failed);
  }

  return { cached, skipped, failed };
}

export function formatOfflineBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
