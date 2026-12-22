import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseTtmlLyrics, parseTtmlTimestamp, unescapeXml } from './ttml';

describe('parseTtmlTimestamp', () => {
  it('parses seconds, ms, MM:SS.mmm, and HH:MM:SS.mmm formats', () => {
    assert.equal(parseTtmlTimestamp('27.395'), 27.395);
    assert.equal(parseTtmlTimestamp('12.5s'), 12.5);
    assert.equal(parseTtmlTimestamp('1500ms'), 1.5);
    assert.equal(parseTtmlTimestamp('01:23.450'), 83.45);
    assert.equal(parseTtmlTimestamp('01:02:03.250'), 3723.25);
    assert.ok(Number.isNaN(parseTtmlTimestamp('')));
    assert.ok(Number.isNaN(parseTtmlTimestamp('invalid')));
  });
});

describe('unescapeXml', () => {
  it('decodes named and numeric XML entities', () => {
    assert.equal(unescapeXml('I&apos;m &amp; &quot;you&quot; &#39;ok&#39; &#x21;'), `I'm & "you" 'ok' !`);
  });
});

describe('parseTtmlLyrics', () => {
  it('parses word and syllable-synced Better Lyrics TTML without breaking joined syllables', () => {
    const ttml = `<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" itunes:timing="Word">
  <head><metadata><title>Test</title></metadata></head>
  <body dur="3:21.570">
    <div>
      <p begin="30.189" end="32.529" ttm:agent="v1"><span begin="30.189" end="30.396">I&apos;ve</span> <span begin="30.396" end="31.839">waited</span> <span begin="31.839" end="31.996">e</span><span begin="31.996" end="32.529">nough</span></p>
      <p begin="00:35.000" end="00:37.500"><span begin="00:35.000" end="00:36.000">Oh</span> <span begin="00:36.000" end="00:37.500">yeah</span><span ttm:role="x-bg"><span begin="00:36.200" end="00:37.200">(yeah)</span></span></p>
    </div>
  </body>
</tt>`;

    const parsed = parseTtmlLyrics(ttml);
    assert.equal(parsed.hasWordTiming, true);
    assert.equal(parsed.synced.length, 3);

    const first = parsed.synced[0];
    assert.equal(first.text, `I've waited enough`);
    assert.equal(first.agent, 'v1');
    assert.equal(first.words?.length, 4);
    assert.equal(first.words?.[0].spaceAfter, true);
    assert.equal(first.words?.[2].text, 'e');
    assert.equal(first.words?.[2].spaceAfter, false);
    assert.equal(first.words?.[3].text, 'nough');

    const bg = parsed.synced.find((l) => l.isBackground);
    assert.ok(bg);
    assert.equal(bg.text, '(yeah)');
    assert.equal(bg.words?.[0].start, 36.2);
  });

  it('parses line-only TTML and marks hasWordTiming as false', () => {
    const ttml = `<tt><body><div><p begin="00:10.000" end="00:14.000">Hello world</p><p begin="00:14.000" end="00:18.000">Second line</p></div></body></tt>`;
    const parsed = parseTtmlLyrics(ttml);
    assert.equal(parsed.hasWordTiming, false);
    assert.equal(parsed.synced.length, 2);
    assert.equal(parsed.synced[0].text, 'Hello world');
    assert.equal(parsed.synced[0].time, 10);
    assert.equal(parsed.synced[0].words, undefined);
    assert.equal(parsed.plain, 'Hello world\nSecond line');
  });

  it('handles empty or malformed input safely', () => {
    assert.deepEqual(parseTtmlLyrics(''), { plain: '', synced: [], hasWordTiming: false });
    assert.deepEqual(parseTtmlLyrics('not xml'), { plain: '', synced: [], hasWordTiming: false });
  });
});
