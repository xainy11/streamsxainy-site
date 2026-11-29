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
  compactTrackForParty,
  compactQueueForParty,
  shouldAutoPromoteGuest,
  decideGuestControlAction,
  decideGuestStateSyncAction,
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

test('compactTrackForParty & compactQueueForParty clamp large queues and strip ephemeral non-live URLs', () => {
  const nonLive = {
    id: 't1',
    title: 'Song',
    artist: 'Artist',
    album: 'Album',
    artwork: 'art.jpg',
    duration: 180,
    audioUrl: 'https://signed-local-blob.example.com/123',
    youtubeId: 'yt123',
  };
  const liveStation = {
    id: 'radio-1',
    title: 'Station',
    artist: 'Live',
    album: '',
    artwork: '',
    duration: 0,
    isLive: true,
    audioUrl: 'https://stream.radio.example.com/live.aac',
  };

  const compactedNonLive = compactTrackForParty(nonLive);
  assert.equal(compactedNonLive.audioUrl, undefined);
  assert.equal(compactedNonLive.youtubeId, 'yt123');
  assert.equal(compactTrackForParty(liveStation).audioUrl, liveStation.audioUrl);

  const bigQueue = Array.from({ length: 60 }, (_, idx) => ({
    ...nonLive,
    id: `t-${idx}`,
    title: `Song ${idx}`,
  }));
  const windowSlice = compactQueueForParty(bigQueue, 25, 10);
  assert.equal(windowSlice.queue.length, 10);
  assert.equal(windowSlice.queue[windowSlice.queueIndex]?.id, 't-25');
});

test('shouldAutoPromoteGuest waits when host exists and promotes only earliest joined member', () => {
  const m1 = { id: 'm1', name: 'A', isHost: false, joinedAt: 100 };
  const m2 = { id: 'm2', name: 'B', isHost: false, joinedAt: 200 };
  const host = { id: 'h1', name: 'Host', isHost: true, joinedAt: 50 };

  assert.equal(shouldAutoPromoteGuest([host, m1, m2], 'm1'), false);
  assert.equal(shouldAutoPromoteGuest([m1, m2], 'm1'), true);
  assert.equal(shouldAutoPromoteGuest([m1, m2], 'm2'), false);
  assert.equal(shouldAutoPromoteGuest([], 'm1'), false);
});

test('decideGuestControlAction defers mid-load controls and reloads errored tracks on play', () => {
  assert.equal(decideGuestControlAction('loading', 'play'), 'defer');
  assert.equal(decideGuestControlAction('loading', 'pause'), 'defer');
  assert.equal(decideGuestControlAction('loading', 'seek'), 'defer');
  assert.equal(decideGuestControlAction('error', 'play'), 'reload');
  assert.equal(decideGuestControlAction('error', 'pause'), 'pause');
  assert.equal(decideGuestControlAction('playing', 'pause'), 'pause');
  assert.equal(decideGuestControlAction('paused', 'play'), 'play');
  assert.equal(decideGuestControlAction('playing', 'seek'), 'seek');
});

test('decideGuestStateSyncAction distinguishes load, defer, reload, pause, and reconcile', () => {
  assert.equal(decideGuestStateSyncAction('playing', false, true), 'load_track');
  assert.equal(decideGuestStateSyncAction('idle', false, false), 'load_track');
  assert.equal(decideGuestStateSyncAction('loading', true, true), 'defer');
  assert.equal(decideGuestStateSyncAction('loading', true, false), 'defer');
  assert.equal(decideGuestStateSyncAction('error', true, true), 'reload');
  assert.equal(decideGuestStateSyncAction('error', true, false), 'pause');
  assert.equal(decideGuestStateSyncAction('playing', true, true), 'reconcile');
  assert.equal(decideGuestStateSyncAction('paused', true, true), 'reconcile');
});

