export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  album: string;
  albumId?: string;
  artwork: string;
  duration: number; // in seconds
  audioUrl?: string;
  isDash?: boolean;
  isrc?: string;
  youtubeId?: string;
  /** SoundCloud permalink (track or set) — resolved to a stream at play time */
  soundcloudUrl?: string;
  /** SoundCloud artist user id / permalink — powers artist pages */
  soundcloudArtistId?: string;
  soundcloudArtistUrl?: string;
  /** Source playlist id for SC imports — powers album/playlist navigation */
  soundcloudPlaylistId?: string;
  year?: string;
  genre?: string;
  isExplicit?: boolean;
  isLive?: boolean;
  source?: 'innertube' | 'addon' | 'stream' | 'curated' | 'soundcloud';
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  artwork: string;
  year: string;
  genre: string;
  trackCount: number;
  duration?: number;
  tracks: MusicTrack[];
}

export interface Artist {
  id: string;
  name: string;
  avatar: string;
  bio?: string;
  monthlyListeners?: string;
  topTracks: MusicTrack[];
  albums: Album[];
  singles: Album[];
  /** Playlist id of the artist's full song list (behind the Songs shelf's "Show all") */
  songsPlaylistId?: string;
  /** "Fans might also like" */
  related?: { id: string; name: string; avatar: string; subtitle: string }[];
}

export interface Playlist {
  id: string;
  title: string;
  subtitle: string;
  curator?: string;
  artwork: string;
  trackCount: number;
  tracks: MusicTrack[];
  /** Epoch ms when the playlist was added locally (SoundCloud imports) */
  addedAt?: number;
  /** Optional user-edited description shown on the playlist page */
  description?: string;
}

export interface SyncedLyricWord {
  text: string;
  start: number; // seconds
  end: number;   // seconds
  /** False when directly joined to the next syllable (e.g. "e" + "nough"). Defaults to true. */
  spaceAfter?: boolean;
}

export interface SyncedLyricLine {
  time: number; // in seconds
  end?: number; // in seconds
  text: string;
  words?: SyncedLyricWord[];
  /** True for background/backing vocal lines (ttm:role="x-bg") */
  isBackground?: boolean;
  /** Optional vocalist agent ID (e.g. "v1", "v2") for duets */
  agent?: string;
}

export interface LyricsData {
  plain?: string;
  ttml?: string;
  synced?: SyncedLyricLine[];
  provider?: string;
  hasWordTiming?: boolean;
}

export interface AddonManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  icon?: string;
  author?: string;
  types: ('stream' | 'search' | 'lyrics')[];
  resources?: string[];
  settings?: { key: string; default: any; options?: { value: any; label?: string }[] }[];
  allowDownloads?: boolean;
  checkValidLossless?: boolean;
}

export interface PartyMember {
  id: string;
  name: string;
  avatar?: string;
  isHost?: boolean;
  joinedAt?: number;
  status?: 'playing' | 'paused' | 'buffering';
}

export type PartyControlMode = 'host' | 'everyone';

export interface PartyRoomSettings {
  controlMode: PartyControlMode;
  allowGuestQueue: boolean;
  isLocked: boolean;
}

export interface PartyChatMessage {
  id: string;
  memberId: string;
  name: string;
  text: string;
  ts: number;
  kind?: 'chat' | 'system';
  isHost?: boolean;
}

export interface PartyReaction {
  id: string;
  emoji: string;
  memberId: string;
  name: string;
  ts: number;
}

export interface PartySyncTelemetry {
  rttMs: number | null;
  clockOffsetMs: number;
  driftMs: number;
  lastSyncAt: number | null;
}

export interface PartyState {
  code: string;
  hostId: string;
  isPlaying: boolean;
  currentTrack?: MusicTrack;
  positionMs: number;
  anchorMs: number;
  serverTimeMs: number;
  members: PartyMember[];
  queue: MusicTrack[];
  settings?: PartyRoomSettings;
}

export interface ReplayStats {
  year: number;
  totalMinutesListened: number;
  totalPlays: number;
  topTracks: { track: MusicTrack; plays: number; minutes: number }[];
  topArtists: { name: string; avatar?: string; plays: number; minutes: number }[];
  topAlbums: { title: string; artist: string; artwork: string; plays: number }[];
}

export interface UserSettings {
  enableLossless: boolean;
  enableDiscordRpc: boolean;
  enableSpotifyCanvas: boolean;
  preferredQuality: 'LOSSLESS' | 'HIGH' | 'LOW';
  lyricProviders: string[];
}
