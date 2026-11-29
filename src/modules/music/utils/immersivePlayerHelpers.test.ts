import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEffectiveLyricTime,
  findActiveLyricIndex,
  isLetterboxedYtArtwork,
  clampSliderRatio,
  formatTrackTime,
  formatRemainingTrackTime,
} from './immersivePlayerHelpers';

test('computeEffectiveLyricTime trusts steeredTime when close to currentTime', () => {
  assert.equal(computeEffectiveLyricTime(42.38, 42.1), 42.38);
});

test('computeEffectiveLyricTime ignores stale steeredTime after track change or seek', () => {
  assert.equal(computeEffectiveLyricTime(148.2, 1.4), 1.4);
  assert.equal(computeEffectiveLyricTime(0, 18.5), 18.5);
  assert.equal(computeEffectiveLyricTime(Number.NaN, -3), 0);
});

test('findActiveLyricIndex resolves current synced lyric line accurately', () => {
  const lines = [
    { time: 5, text: 'Line 1' },
    { time: 12, text: 'Line 2' },
    { time: 20, text: 'Line 3' },
  ];
  assert.equal(findActiveLyricIndex(lines, 2), -1);
  assert.equal(findActiveLyricIndex(lines, 5), 0);
  assert.equal(findActiveLyricIndex(lines, 11.99), 0);
  assert.equal(findActiveLyricIndex(lines, 12), 1);
  assert.equal(findActiveLyricIndex(lines, 99), 2);
  assert.equal(findActiveLyricIndex(null, 10), -1);
});

test('isLetterboxedYtArtwork detects 4:3 YouTube thumbnails only', () => {
  assert.equal(isLetterboxedYtArtwork('https://i.ytimg.com/vi/abc123/hqdefault.jpg'), true);
  assert.equal(isLetterboxedYtArtwork('https://i.ytimg.com/vi/abc123/sddefault.jpg?sqp=1'), true);
  assert.equal(isLetterboxedYtArtwork('https://i.ytimg.com/vi/abc123/maxresdefault.jpg'), false);
  assert.equal(isLetterboxedYtArtwork('https://lh3.googleusercontent.com/cover'), false);
  assert.equal(isLetterboxedYtArtwork(undefined), false);
});

test('clampSliderRatio clamps cleanly and handles zero width', () => {
  assert.equal(clampSliderRatio(150, 100, 200), 0.25);
  assert.equal(clampSliderRatio(50, 100, 200), 0);
  assert.equal(clampSliderRatio(500, 100, 200), 1);
  assert.equal(clampSliderRatio(120, 100, 0), 0);
});

test('time formatters handle zero, negative, and multi-minute durations', () => {
  assert.equal(formatTrackTime(0), '0:00');
  assert.equal(formatTrackTime(205), '3:25');
  assert.equal(formatRemainingTrackTime(0), '-0:00');
  assert.equal(formatRemainingTrackTime(65), '-1:05');
});
