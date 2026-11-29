import test from 'node:test';
import assert from 'node:assert/strict';

// AudioEngine start-up tests against a fake YouTube iframe player.
// Browser globals are stubbed BEFORE the engine (and shaka-player) is imported.
const g: any = globalThis;
g.window = g; g.self = g;
g.location = { origin: 'http://localhost' };
const el = () => ({ style: {}, appendChild() {}, setAttribute() {}, addEventListener() {}, removeEventListener() {} });
g.document = { getElementById: () => null, createElement: el, head: { appendChild() {} }, body: { appendChild() {} } };
Object.defineProperty(g, 'navigator', { value: { userAgent: 'node-test', platform: 'test', vendor: '', userAgentData: undefined, languages: ['en'], language: 'en' }, configurable: true });
g.AudioContext = undefined; g.requestAnimationFrame = () => 0; g.cancelAnimationFrame = () => {};

let fakeEvents: any = null;
const calls: string[] = [];
g.YT = { Player: class { constructor(_id: string, opts: any) { fakeEvents = opts.events; setTimeout(() => fakeEvents.onReady(), 5); }
  loadVideoById(o: any) { calls.push('load:' + o.videoId + ':' + o.suggestedQuality); }
  playVideo() { calls.push('play'); } pauseVideo() { calls.push('pause'); } setVolume() {} mute() {} unMute() {} setPlaybackQuality() {}
  getCurrentTime() { return 0; } getDuration() { return 100; } seekTo() {} destroy() {} } };

const audio: any = { crossOrigin: '', pause() {}, removeAttribute() {}, load() {}, volume: 1, muted: false, play: async () => {}, addEventListener() {}, removeEventListener() {}, currentTime: 0, paused: false, ended: false, readyState: 4, networkState: 1 };


const tick = (ms: number) => new Promise(r => setTimeout(r, ms));

test('YouTube start-up reports what YouTube actually did', async () => {
  const { MusicAudioEngine } = await import('./AudioEngine');
  const statuses: string[] = [];
  const errors: any[] = [];
  const engine = new MusicAudioEngine(audio, { onStatusChange: s => statuses.push(s), onYouTubeError: c => errors.push(c) });

  // Player not ready yet: video must still be loaded exactly once, never claimed as playing early
  const p1 = engine.playYouTube('abc');
  await tick(40);
  assert.equal(calls.filter(c => c.startsWith('load:')).length, 1, 'no duplicate load after ready');
  assert.equal(calls[0], 'load:abc:tiny', 'low-quality hint for a faster start');
  let settled = false;
  p1.then(() => { settled = true; });
  await tick(10);
  assert.equal(settled, false, 'must not claim playing before YouTube confirms');
  fakeEvents.onStateChange({ data: 1 });
  assert.equal(await p1, 'playing');
  assert.ok(statuses.includes('playing'));

  // Embedding refused (150) -> 'error' so the app can try another upload
  const p2 = engine.playYouTube('no-embed');
  await tick(10);
  fakeEvents.onError({ data: 150 });
  assert.equal(await p2, 'error');
  assert.equal(errors[0], 150);

  // Rapid switching: the older request is superseded, the newest wins
  const p3 = engine.playYouTube('first');
  await tick(10);
  const p4 = engine.playYouTube('second');
  assert.equal(await p3, 'superseded');
  fakeEvents.onStateChange({ data: 1 });
  assert.equal(await p4, 'playing');

  // Autoplay blocked: never starts -> 'blocked' (UI shows a play button), after one nudge
  assert.equal(await engine.playYouTube('stuck'), 'blocked');
  assert.ok(calls.includes('play'), 'nudged once before giving up');
  engine.destroy();
});

test('isPrematureTrackEnd detects mid-song drops without misclassifying previews or retries', async () => {
  const { isPrematureTrackEnd } = await import('./AudioEngine');
  assert.equal(isPrematureTrackEnd(65, 210, 0, 'Hi-Res FLAC'), true);
  assert.equal(isPrematureTrackEnd(199, 210, 0, 'Hi-Res FLAC'), false);
  assert.equal(isPrematureTrackEnd(30, 210, 0, 'Apple Preview (30s)'), false);
  assert.equal(isPrematureTrackEnd(65, 210, 2, 'Hi-Res FLAC'), false);
  assert.equal(isPrematureTrackEnd(15, 30, 0, 'Custom Stream'), false);
  assert.equal(isPrematureTrackEnd(2, 210, 0, 'Hi-Res FLAC'), false);
});

test('Wall-clock fades complete even when document is hidden without requestAnimationFrame', async () => {
  const { MusicAudioEngine } = await import('./AudioEngine');
  const fadeAudio: any = { ...audio, volume: 1 };
  const engine = new MusicAudioEngine(fadeAudio);

  g.document.hidden = true;
  engine.startFadeOut(1200);
  assert.equal(fadeAudio.volume, 0, 'hidden tab must snap fade-out cleanly to 0');
  assert.equal(engine.isFaded(), true);

  engine.startFadeIn(900);
  assert.equal(fadeAudio.volume, 1, 'hidden tab must snap fade-in cleanly back to full volume');
  assert.equal(engine.isFaded(), false);

  g.document.hidden = false;
  engine.startFadeOut(80);
  await tick(130);
  assert.equal(fadeAudio.volume, 0, 'wall-clock interval fade-out reaches 0 without rAF');
  engine.startFadeIn(80);
  await tick(130);
  assert.equal(fadeAudio.volume, 1, 'wall-clock interval fade-in restores volume without rAF');

  engine.destroy();
});

test('Unexpected YouTube background pause nudges resume instead of pausing while pause() sets intentionalPause', async () => {
  const { MusicAudioEngine } = await import('./AudioEngine');
  const statuses: string[] = [];
  const engine = new MusicAudioEngine({ ...audio }, { onStatusChange: s => statuses.push(s) });

  const playPromise = engine.playYouTube('bg-track');
  await tick(20);
  fakeEvents.onStateChange({ data: 1 });
  assert.equal(await playPromise, 'playing');
  assert.equal(engine.getPlaybackHealth().intentionalPause, false);

  const playCallsBefore = calls.filter(c => c === 'play').length;
  statuses.length = 0;
  fakeEvents.onStateChange({ data: 2 });
  await tick(290);
  assert.equal(statuses.includes('paused'), false, 'unexpected state 2 must not mark playback paused');
  assert.ok(calls.filter(c => c === 'play').length > playCallsBefore, 'unexpected state 2 nudges playVideo()');

  engine.pause();
  assert.equal(engine.getPlaybackHealth().intentionalPause, true);
  fakeEvents.onStateChange({ data: 2 });
  assert.equal(statuses.includes('paused'), true, 'explicit pause() allows paused status');
  assert.equal(engine.getPlaybackHealth().paused, true);

  engine.destroy();
});

test('unlockForAutoplay primes idle HTMLAudioElement with silent pulse and clears cleanly without firing onEnded', async () => {
  const { MusicAudioEngine, isSilentUnlockSrc, SILENT_UNLOCK_DATA_URI } = await import('./AudioEngine');
  const listeners: Record<string, Function[]> = {};
  let endedCount = 0;
  let playCalls = 0;
  const mobileAudio: any = {
    crossOrigin: '',
    src: '',
    currentSrc: '',
    volume: 1,
    muted: false,
    paused: true,
    ended: false,
    readyState: 0,
    networkState: 0,
    currentTime: 0,
    getAttribute(attr: string) { return attr === 'src' ? this.src : null; },
    removeAttribute(attr: string) { if (attr === 'src') { this.src = ''; this.currentSrc = ''; } },
    load() {},
    pause() { this.paused = true; },
    async play() {
      playCalls += 1;
      this.currentSrc = this.src;
      this.paused = false;
    },
    addEventListener(ev: string, fn: Function) { (listeners[ev] ||= []).push(fn); },
    removeEventListener() {},
  };

  const engine = new MusicAudioEngine(mobileAudio, { onEnded: () => { endedCount += 1; } });
  engine.unlockForAutoplay();
  assert.equal(playCalls, 1, 'unlockForAutoplay triggers a synchronous play() gesture');
  assert.equal(isSilentUnlockSrc(SILENT_UNLOCK_DATA_URI), true);
  assert.equal(isSilentUnlockSrc('https://cdn.example.com/song.mp3'), false);

  // Even if 'ended' fires while holding the silent pulse, onEnded must not advance tracks
  mobileAudio.src = SILENT_UNLOCK_DATA_URI;
  mobileAudio.currentSrc = SILENT_UNLOCK_DATA_URI;
  for (const fn of listeners.ended || []) fn();
  assert.equal(endedCount, 0, 'silent unlock pulse must not emit onEnded');

  await tick(20);
  assert.equal(mobileAudio.src, '', 'unlock pulse clears src cleanly after play resolves');
  engine.destroy();
});

test('constructor strips crossorigin and does not hijack audio via WebAudio createMediaElementSource', async () => {
  const { MusicAudioEngine } = await import('./AudioEngine');
  let createSourceCalled = false;
  g.AudioContext = class {
    state = 'running';
    destination = {};
    createMediaElementSource() {
      createSourceCalled = true;
      return { connect() {} };
    }
    resume() { return Promise.resolve(); }
  };

  let removedAttr = '';
  const nativeAudio: any = {
    ...audio,
    crossOrigin: 'anonymous',
    removeAttribute(attr: string) {
      removedAttr = attr;
      if (attr.toLowerCase() === 'crossorigin') this.crossOrigin = null;
    },
  };
  const engine = new MusicAudioEngine(nativeAudio);
  assert.equal(removedAttr, 'crossorigin');
  assert.equal(createSourceCalled, false);
  await engine.resumeAudioContext();
  assert.equal(createSourceCalled, false);

  engine.destroy();
  g.AudioContext = undefined;
});

test('deferred HTML5 seek applies cleanly once loadedmetadata fires on mobile browsers', async () => {
  const { MusicAudioEngine } = await import('./AudioEngine');
  const listeners: Record<string, Function[]> = {};
  const progressiveAudio: any = {
    ...audio,
    src: 'https://cdn.example.com/song.mp3',
    currentSrc: 'https://cdn.example.com/song.mp3',
    readyState: 0,
    duration: NaN,
    currentTime: 0,
    getAttribute(attr: string) { return attr === 'src' ? this.src : null; },
    addEventListener(ev: string, fn: Function) { (listeners[ev] ||= []).push(fn); },
    removeEventListener() {},
  };

  let reportedSeekTime = -1;
  const engine = new MusicAudioEngine(progressiveAudio, {
    onTimeUpdate(t) { reportedSeekTime = t; },
  });

  // Seek while metadata is still loading (readyState === 0)
  engine.seek(42);
  assert.equal(progressiveAudio.currentTime, 0, 'cannot apply currentTime while readyState === 0');

  // Metadata arrives
  progressiveAudio.readyState = 1;
  progressiveAudio.duration = 210;
  for (const fn of listeners.loadedmetadata || []) fn();

  assert.equal(progressiveAudio.currentTime, 42, 'deferred seek is flushed when metadata loads');
  assert.equal(reportedSeekTime, 42, 'timeupdate callback receives flushed timestamp');
  engine.destroy();
});

test('play() skips invoking native HTMLAudioElement.play when src is empty or holding unlock pulse', async () => {
  const { MusicAudioEngine, SILENT_UNLOCK_DATA_URI } = await import('./AudioEngine');
  let playInvoked = 0;
  const idleAudio: any = {
    ...audio,
    src: '',
    currentSrc: '',
    getAttribute(attr: string) { return attr === 'src' ? this.src : null; },
    async play() { playInvoked += 1; },
  };
  const engine = new MusicAudioEngine(idleAudio);
  await engine.play();
  assert.equal(playInvoked, 0, 'does not invoke native play on empty src');

  idleAudio.src = SILENT_UNLOCK_DATA_URI;
  idleAudio.currentSrc = SILENT_UNLOCK_DATA_URI;
  await engine.play();
  assert.equal(playInvoked, 0, 'does not invoke native play on silent unlock data URI');

  idleAudio.src = 'https://cdn.example.com/real.mp3';
  idleAudio.currentSrc = 'https://cdn.example.com/real.mp3';
  await engine.play();
  assert.equal(playInvoked, 1, 'invokes native play when a real audio src is loaded');
  engine.destroy();
});
