import test from 'node:test';
import assert from 'node:assert/strict';

// Stub import.meta.env globals if running directly in Node
const g: any = globalThis;
if (!g.window) g.window = g;
if (!g.document) {
  g.document = {
    addEventListener() {},
    removeEventListener() {},
    visibilityState: 'visible',
  };
}

import {
  pickBestClockSample,
  shouldAcceptSequencedPacket,
  computePlayheadPositionMs,
  isValidPartyCode,
} from './listenTogether';

test('pickBestClockSample selects lowest-RTT sample and rejects outliers', () => {
  const samples = [
    { rttMs: 420, offsetMs: 1200, receivedAt: 1 },
    { rttMs: 24, offsetMs: 140, receivedAt: 2 }, // lowest jitter
    { rttMs: 180, offsetMs: 220, receivedAt: 3 },
  ];
  const initial = pickBestClockSample(samples, 0, false);
  assert.ok(initial);
  assert.equal(initial.bestRttMs, 24);
  assert.equal(initial.offsetMs, 140);

  // Subsequent sample blends smoothly rather than snapping abruptly
  const blended = pickBestClockSample(
    [{ rttMs: 30, offsetMs: 180, receivedAt: 4 }],
    140,
    true
  );
  assert.ok(blended);
  assert.equal(blended.bestRttMs, 30);
  assert.ok(blended.offsetMs > 140 && blended.offsetMs < 180);

  // Extreme RTT spikes (>= 15s) or clock skew > 1 day are ignored
  assert.equal(
    pickBestClockSample([{ rttMs: 20_000, offsetMs: 50, receivedAt: 5 }], 0, false),
    null
  );
});

test('shouldAcceptSequencedPacket rejects stale seq numbers and accepts newer host epochs', () => {
  assert.equal(shouldAcceptSequencedPacket(100, 5, 100, 4), true);
  assert.equal(shouldAcceptSequencedPacket(100, 4, 100, 5), false); // stale
  assert.equal(shouldAcceptSequencedPacket(101, 1, 100, 99), true); // new epoch resets seq cleanly
  assert.equal(shouldAcceptSequencedPacket(99, 200, 100, 1), false); // old host epoch ignored
});

test('computePlayheadPositionMs extrapolates only when playing', () => {
  assert.equal(computePlayheadPositionMs(10_000, 5_000, true, 7_500), 12_500);
  assert.equal(computePlayheadPositionMs(10_000, 5_000, false, 7_500), 10_000);
  assert.equal(computePlayheadPositionMs(10_000, 8_000, true, 7_500), 10_000);
});

test('isValidPartyCode validates 6-char room codes', () => {
  assert.equal(isValidPartyCode('abc234'), true);
  assert.equal(isValidPartyCode('XYZ987'), true);
  assert.equal(isValidPartyCode('AB12'), false);
  assert.equal(isValidPartyCode('AB-123'), false);
});
