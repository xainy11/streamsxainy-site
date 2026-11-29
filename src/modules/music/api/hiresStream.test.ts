import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHiresDownloadFilename,
  extractRawUpstreamUrl,
  buildHiresDownloadUrl,
} from './hiresStream';

test('buildHiresDownloadFilename formats sanitized Artist - Title with container extension', () => {
  assert.equal(
    buildHiresDownloadFilename('Blinding: Lights?', 'The / Weeknd', { container: 'flac' }),
    'The Weeknd - Blinding Lights.flac'
  );
  assert.equal(
    buildHiresDownloadFilename('Track', 'Artist', { codec: 'mp3', container: 'mpeg' }),
    'Artist - Track.mp3'
  );
});

test('extractRawUpstreamUrl unwraps /api/hires-stream proxy URLs cleanly', () => {
  const raw = 'https://streaming-qobuz-std.akamaized.net/file?uid=123';
  const proxied = `http://localhost:3000/api/hires-stream?proxy=${encodeURIComponent(raw)}`;
  assert.equal(extractRawUpstreamUrl(proxied), raw);
  assert.equal(extractRawUpstreamUrl(raw), raw);
});

test('buildHiresDownloadUrl generates same-origin attachment download endpoint', () => {
  const raw = 'https://audio.monochrome.st/track.flac';
  const url = buildHiresDownloadUrl(raw, 'Artist - Track.flac');
  assert.equal(
    url,
    `/api/hires-stream?proxy=${encodeURIComponent(raw)}&download=1&filename=Artist%20-%20Track.flac`
  );
});
