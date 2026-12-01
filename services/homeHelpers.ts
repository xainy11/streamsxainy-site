import { MediaType, TMDBResult } from '../types';
import {
  TMDB_BACKDROP_W300,
  TMDB_BACKDROP_W780,
  TMDB_BACKDROP_W1280,
  TMDB_POSTER_BASE,
  POSTER_FALLBACK_SVG,
  BACKDROP_FALLBACK_SVG,
} from '../constants';

export interface ActiveFilterChip {
  key: 'genre' | 'provider' | 'year' | 'sort';
  label: string;
  value: string;
}

/**
 * Safely resolves TMDB relative paths, full http(s) URLs (e.g. AniList covers),
 * or missing paths into a valid display image URL with deterministic fallback.
 */
export function resolveMediaImageUrl(
  path: string | null | undefined,
  variant: 'poster' | 'backdrop-sm' | 'backdrop-md' | 'backdrop-lg' = 'poster'
): string {
  const fallback = variant === 'poster' ? POSTER_FALLBACK_SVG : BACKDROP_FALLBACK_SVG;
  if (!path || typeof path !== 'string') return fallback;
  const trimmed = path.trim();
  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:')) {
    return trimmed;
  }
  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  switch (variant) {
    case 'backdrop-sm':
      return `${TMDB_BACKDROP_W300}${normalized}`;
    case 'backdrop-md':
      return `${TMDB_BACKDROP_W780}${normalized}`;
    case 'backdrop-lg':
      return `${TMDB_BACKDROP_W1280}${normalized}`;
    case 'poster':
    default:
      return `${TMDB_POSTER_BASE}${normalized}`;
  }
}

export function extractReleaseYear(item?: Pick<TMDBResult, 'release_date' | 'first_air_date'> | null): string {
  if (!item) return '';
  const raw = item.first_air_date || item.release_date || '';
  const match = /^(\d{4})/.exec(raw.trim());
  return match ? match[1] : '';
}

export function formatPlaybackClock(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}m`;
  }
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function computeWatchProgressPercent(
  progress?: number,
  currentTime?: number,
  duration?: number
): number {
  if (typeof progress === 'number' && Number.isFinite(progress) && progress > 0) {
    return Math.min(100, Math.max(4, Math.round(progress)));
  }
  if (
    typeof currentTime === 'number' &&
    typeof duration === 'number' &&
    Number.isFinite(currentTime) &&
    Number.isFinite(duration) &&
    duration > 0 &&
    currentTime > 0
  ) {
    return Math.min(100, Math.max(4, Math.round((currentTime / duration) * 100)));
  }
  return 10;
}

export function formatHeroMetadataParts(
  item: TMDBResult,
  genreNames: string[] = []
): string[] {
  const parts: string[] = [];
  parts.push(item.media_type === MediaType.TV ? 'TV Series' : 'Feature Film');
  const year = extractReleaseYear(item);
  if (year) parts.push(year);
  for (const g of genreNames.slice(0, 2)) {
    if (g) parts.push(g);
  }
  return parts;
}

export function buildActiveFilterChips(params: {
  selectedGenre?: number;
  genreName?: string;
  selectedProvider?: number;
  providerName?: string;
  selectedYear?: number;
  sortBy?: string;
}): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  if (params.selectedGenre) {
    chips.push({
      key: 'genre',
      label: 'Genre',
      value: params.genreName || `#${params.selectedGenre}`,
    });
  }
  if (params.selectedProvider) {
    chips.push({
      key: 'provider',
      label: 'Platform',
      value: params.providerName || `#${params.selectedProvider}`,
    });
  }
  if (params.selectedYear) {
    chips.push({
      key: 'year',
      label: 'Year',
      value: String(params.selectedYear),
    });
  }
  if (params.sortBy && params.sortBy !== 'popularity.desc') {
    const sortLabels: Record<string, string> = {
      'vote_average.desc': 'Highest Rated',
      'primary_release_date.desc': 'Newest First',
      'revenue.desc': 'Box Office',
    };
    chips.push({
      key: 'sort',
      label: 'Sort',
      value: sortLabels[params.sortBy] || params.sortBy,
    });
  }
  return chips;
}

export function filterCatalogByKeyword(items: TMDBResult[], keyword: string): TMDBResult[] {
  const q = keyword.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => {
    const title = (item.title || item.name || '').toLowerCase();
    const overview = (item.overview || '').toLowerCase();
    return title.includes(q) || overview.includes(q);
  });
}

export function curateHeroSlides(trending: TMDBResult[] | undefined, limit = 6): TMDBResult[] {
  if (!Array.isArray(trending) || trending.length === 0) return [];
  const seen = new Set<string>();
  const curated: TMDBResult[] = [];
  for (const item of trending) {
    if (!item || !item.id || !item.backdrop_path) continue;
    const key = `${item.media_type || 'media'}-${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    curated.push(item);
    if (curated.length >= limit) break;
  }
  return curated.length > 0 ? curated : trending.slice(0, limit);
}
