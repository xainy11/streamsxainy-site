import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveMediaImageUrl,
  extractReleaseYear,
  formatPlaybackClock,
  computeWatchProgressPercent,
  formatHeroMetadataParts,
  buildActiveFilterChips,
  filterCatalogByKeyword,
  curateHeroSlides,
} from './homeHelpers.ts';
import { MediaType, TMDBResult } from '../types.ts';

test('resolveMediaImageUrl handles TMDB paths, full URLs, and missing paths safely', () => {
  assert.equal(
    resolveMediaImageUrl('/abc.jpg', 'poster'),
    'https://image.tmdb.org/t/p/w342/abc.jpg'
  );
  assert.equal(
    resolveMediaImageUrl('abc.jpg', 'backdrop-sm'),
    'https://image.tmdb.org/t/p/w300/abc.jpg'
  );
  assert.equal(
    resolveMediaImageUrl('https://s4.anilist.co/file/cover.jpg', 'backdrop-sm'),
    'https://s4.anilist.co/file/cover.jpg'
  );
  assert.ok(resolveMediaImageUrl(null, 'poster').startsWith('data:image/svg+xml'));
  assert.ok(resolveMediaImageUrl('', 'backdrop-lg').startsWith('data:image/svg+xml'));
});

test('extractReleaseYear extracts 4-digit year cleanly from movie or tv dates', () => {
  assert.equal(extractReleaseYear({ release_date: '2026-05-14' } as TMDBResult), '2026');
  assert.equal(extractReleaseYear({ first_air_date: '2024-11-01' } as TMDBResult), '2024');
  assert.equal(extractReleaseYear({ release_date: '' } as TMDBResult), '');
  assert.equal(extractReleaseYear(null), '');
});

test('formatPlaybackClock formats seconds and hours cleanly', () => {
  assert.equal(formatPlaybackClock(0), '0:00');
  assert.equal(formatPlaybackClock(65), '1:05');
  assert.equal(formatPlaybackClock(3720), '1h 2m');
});

test('computeWatchProgressPercent clamps and computes percentage accurately', () => {
  assert.equal(computeWatchProgressPercent(62), 62);
  assert.equal(computeWatchProgressPercent(undefined, 1800, 3600), 50);
  assert.equal(computeWatchProgressPercent(undefined, 10, 3600), 4);
  assert.equal(computeWatchProgressPercent(140), 100);
});

test('formatHeroMetadataParts outputs zero-pill inline metadata cleanly', () => {
  const movie = { id: 1, title: 'Dune', media_type: MediaType.MOVIE, release_date: '2026-03-01' } as TMDBResult;
  assert.deepEqual(formatHeroMetadataParts(movie, ['Sci-Fi', 'Adventure', 'Drama']), [
    'Feature Film',
    '2026',
    'Sci-Fi',
    'Adventure',
  ]);
  const tv = { id: 2, name: 'Severance', media_type: MediaType.TV, first_air_date: '2025-01-17' } as TMDBResult;
  assert.deepEqual(formatHeroMetadataParts(tv, ['Thriller']), ['TV Series', '2025', 'Thriller']);
});

test('buildActiveFilterChips builds human-readable active filters', () => {
  const chips = buildActiveFilterChips({
    selectedGenre: 878,
    genreName: 'Sci-Fi',
    selectedProvider: 8,
    providerName: 'Netflix',
    selectedYear: 2025,
    sortBy: 'vote_average.desc',
  });
  assert.deepEqual(chips, [
    { key: 'genre', label: 'Genre', value: 'Sci-Fi' },
    { key: 'provider', label: 'Platform', value: 'Netflix' },
    { key: 'year', label: 'Year', value: '2025' },
    { key: 'sort', label: 'Sort', value: 'Highest Rated' },
  ]);
  assert.deepEqual(buildActiveFilterChips({ sortBy: 'popularity.desc' }), []);
});

test('filterCatalogByKeyword filters case-insensitively across title, name, and overview', () => {
  const sample = [
    { id: 1, title: 'Dune: Part Three', overview: 'Desert sci-fi epic', media_type: MediaType.MOVIE },
    { id: 2, name: 'Severance', overview: 'Office mystery thriller', media_type: MediaType.TV },
  ] as TMDBResult[];
  assert.equal(filterCatalogByKeyword(sample, 'dune').length, 1);
  assert.equal(filterCatalogByKeyword(sample, 'mystery').length, 1);
  assert.equal(filterCatalogByKeyword(sample, '   ').length, 2);
});

test('curateHeroSlides prefers items with backdrops and deduplicates by type+id', () => {
  const items = [
    { id: 1, title: 'No Backdrop', backdrop_path: null, media_type: MediaType.MOVIE },
    { id: 2, title: 'Valid 1', backdrop_path: '/a.jpg', media_type: MediaType.MOVIE },
    { id: 2, title: 'Valid 1 Dup', backdrop_path: '/a.jpg', media_type: MediaType.MOVIE },
    { id: 3, name: 'Valid 2', backdrop_path: '/b.jpg', media_type: MediaType.TV },
  ] as TMDBResult[];
  const curated = curateHeroSlides(items, 5);
  assert.equal(curated.length, 2);
  assert.deepEqual(curated.map((c) => c.id), [2, 3]);
});
