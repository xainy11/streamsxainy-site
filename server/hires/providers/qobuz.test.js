import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  parseAuthTokens,
  isQobuzConfigured,
  formatIdsForQuality,
  generateQobuzSignature,
  mapQobuzTrack,
} from './qobuz.js';

test('parseAuthTokens supports JSON arrays and delimited strings', () => {
  assert.deepEqual(parseAuthTokens('["tok1","tok2"]'), ['tok1', 'tok2']);
  assert.deepEqual(parseAuthTokens('tokA, tokB'), ['tokA', 'tokB']);
  assert.deepEqual(parseAuthTokens(''), []);
});

test('isQobuzConfigured requires appId, secret, and at least one token', () => {
  assert.equal(isQobuzConfigured({}), false);
  assert.equal(isQobuzConfigured({ QOBUZ_APP_ID: '123', QOBUZ_SECRET: 'sec' }), false);
  assert.equal(
    isQobuzConfigured({ QOBUZ_APP_ID: '123', QOBUZ_SECRET: 'sec', QOBUZ_AUTH_TOKENS: '["t1"]' }),
    true
  );
});

test('generateQobuzSignature computes expected MD5 request_sig', () => {
  const sig = generateQobuzSignature('998877', 27, 1700000000, 'mysecret');
  const expected = crypto
    .createHash('md5')
    .update('trackgetFileUrlformat_id27intentstreamtrack_id9988771700000000mysecret')
    .digest('hex');
  assert.equal(sig, expected);
});

test('formatIdsForQuality prioritizes hi-res FLAC formats for lossless and CD/MP3 for high', () => {
  assert.deepEqual(formatIdsForQuality('LOSSLESS'), [27, 7, 6, 5]);
  assert.deepEqual(formatIdsForQuality('HIGH'), [6, 5]);
});

test('mapQobuzTrack formats hi-res Qobuz catalog entries cleanly', () => {
  const mapped = mapQobuzTrack({
    id: 123456,
    title: 'After Hours',
    version: 'Remastered',
    duration: 361,
    streamable: true,
    hires: true,
    maximum_bit_depth: 24,
    maximum_sampling_rate: 96,
    isrc: 'USUG12000650',
    performer: { name: 'The Weeknd' },
    album: {
      title: 'After Hours',
      image: { large: 'https://static.qobuz.com/images/covers/600.jpg' },
    },
  });
  assert.equal(mapped.id, 'qb:123456');
  assert.equal(mapped.title, 'After Hours (Remastered)');
  assert.equal(mapped.artist, 'The Weeknd');
  assert.equal(mapped.audioQuality, 'HI_RES_LOSSLESS');
  assert.equal(mapped.source, 'Qobuz');
  assert.equal(mapped._maxSampleRate, 96000);
  assert.equal(mapQobuzTrack({ id: 999, title: 'Disabled', streamable: false }), null);
});
