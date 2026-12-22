import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePartyCode,
  isValidPartyCode,
  generatePartyCode,
  buildWatchPartyInviteUrl,
  parseWatchPartyFromSearch,
} from './watchParty';

describe('watchParty helpers', () => {
  it('normalizes and validates party codes', () => {
    assert.equal(normalizePartyCode(' ab-12c '), 'AB12C');
    assert.equal(isValidPartyCode('AB12CD'), true);
    assert.equal(isValidPartyCode('ab1'), false);
    assert.equal(isValidPartyCode('ABCDEFGHIJKLM'), false);
  });

  it('generates valid codes within requested length', () => {
    const code = generatePartyCode(6);
    assert.equal(code.length, 6);
    assert.equal(isValidPartyCode(code), true);
  });

  it('builds and parses invite links with optional timestamp', () => {
    const url = buildWatchPartyInviteUrl('https://xainy.me/watch/movie/550', 'abc123', 124.8);
    assert.equal(url, 'https://xainy.me/watch/movie/550?party=ABC123&t=124');
    const parsed = parseWatchPartyFromSearch('?party=abc123&t=124');
    assert.deepEqual(parsed, { code: 'ABC123', timeSec: 124 });
  });

  it('ignores invalid party codes or negative timestamps', () => {
    assert.deepEqual(parseWatchPartyFromSearch('?party=x&t=-5'), { code: null, timeSec: null });
  });
});
