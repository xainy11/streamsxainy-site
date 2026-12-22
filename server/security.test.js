import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedOrigin,
  isAuthorizedCaller,
  checkRateLimit,
  signProxyUrl,
  verifyProxySignature,
} from './security.js';
import { createCircuitBreaker } from './circuitBreaker.js';

test('isAllowedOrigin permits xainy.me, localhost, and matching host only', () => {
  assert.equal(isAllowedOrigin('https://xainy.me'), true);
  assert.equal(isAllowedOrigin('https://www.xainy.me'), true);
  assert.equal(isAllowedOrigin('http://localhost:3000'), true);
  assert.equal(isAllowedOrigin('https://preview.example.com', 'preview.example.com'), true);
  assert.equal(isAllowedOrigin('https://evil.example.com', 'xainy.me'), false);
  assert.equal(isAllowedOrigin('javascript:alert(1)', 'xainy.me'), false);
});

test('isAuthorizedCaller blocks unknown cross-origin callers and bare spoofed Host headers', () => {
  assert.equal(isAuthorizedCaller({ headers: { origin: 'https://evil.site', host: 'xainy.me' } }), false);
  assert.equal(isAuthorizedCaller({ headers: { host: 'xainy.me' } }), false);
  assert.equal(isAuthorizedCaller({ headers: { host: 'xainy.me', 'sec-fetch-site': 'same-origin' } }), true);
  assert.equal(isAuthorizedCaller({ headers: { host: 'localhost:3000' } }), true);
  assert.equal(isAuthorizedCaller({ headers: { origin: 'https://www.xainy.me', host: 'xainy.me' } }), true);
});

test('signProxyUrl and verifyProxySignature validate HMAC and expiry', () => {
  const target = 'https://rr1---sn.googlevideo.com/videoplayback?id=abc';
  const { exp, sig } = signProxyUrl(target, 60_000);
  assert.equal(verifyProxySignature(target, exp, sig), true);
  assert.equal(verifyProxySignature(`${target}x`, exp, sig), false);
  assert.equal(verifyProxySignature(target, exp, 'tampered'), false);
  const expired = signProxyUrl(target, -1000);
  assert.equal(verifyProxySignature(target, expired.exp, expired.sig), false);
});

test('checkRateLimit blocks requests over threshold', () => {
  const req = { headers: { 'x-forwarded-for': '203.0.113.9' } };
  const bucket = `test-${Date.now()}`;
  assert.equal(checkRateLimit(req, { bucket, maxRequests: 2, windowMs: 60_000 }).allowed, true);
  assert.equal(checkRateLimit(req, { bucket, maxRequests: 2, windowMs: 60_000 }).allowed, true);
  assert.equal(checkRateLimit(req, { bucket, maxRequests: 2, windowMs: 60_000 }).allowed, false);
});

test('circuitBreaker opens after threshold and recovers after cooldown', async () => {
  const cb = createCircuitBreaker({ failureThreshold: 2, cooldownMs: 50 });
  assert.equal(cb.isOpen('p1'), false);
  cb.recordFailure('p1', new Error('boom'));
  assert.equal(cb.isOpen('p1'), false);
  cb.recordFailure('p1', new Error('boom2'));
  assert.equal(cb.isOpen('p1'), true);
  await new Promise((r) => setTimeout(r, 65));
  assert.equal(cb.isOpen('p1'), false);
  cb.recordSuccess('p1');
  assert.equal(cb.getSnapshot().p1.open, false);
});
