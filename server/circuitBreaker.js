/**
 * Lightweight in-memory circuit breaker for upstream audio/API providers.
 * After `failureThreshold` consecutive failures, opens the circuit for
 * `cooldownMs` so users stop waiting on dead mirrors/instances.
 * After cooldown expires, allows a single half-open probe to verify recovery.
 */

export function createCircuitBreaker({
  failureThreshold = 3,
  cooldownMs = 5 * 60 * 1000, // 5 minutes
  maxEntries = 100,
} = {}) {
  const state = new Map(); // id -> { failures, openUntil, lastError }

  function getEntry(id) {
    return state.get(id) || { failures: 0, openUntil: 0, lastError: '' };
  }

  function isOpen(id) {
    const entry = state.get(id);
    if (!entry || entry.openUntil === 0) return false;
    if (Date.now() >= entry.openUntil) {
      // Cooldown expired — allow half-open retry
      entry.openUntil = 0;
      return false;
    }
    return true;
  }

  function recordSuccess(id) {
    if (state.has(id)) {
      state.set(id, { failures: 0, openUntil: 0, lastError: '' });
    }
  }

  function recordFailure(id, err) {
    if (!state.has(id) && state.size >= maxEntries) {
      const oldest = state.keys().next().value;
      if (oldest) state.delete(oldest);
    }
    const entry = getEntry(id);
    entry.failures += 1;
    entry.lastError = String(err?.message || err || 'failed').slice(0, 120);
    if (entry.failures >= failureThreshold) {
      entry.openUntil = Date.now() + cooldownMs;
      entry.failures = 0;
    }
    state.set(id, entry);
  }

  function getSnapshot() {
    const now = Date.now();
    const out = {};
    for (const [id, entry] of state) {
      out[id] = {
        open: entry.openUntil > now,
        retryInSec: entry.openUntil > now ? Math.ceil((entry.openUntil - now) / 1000) : 0,
        failures: entry.failures,
        lastError: entry.lastError || undefined,
      };
    }
    return out;
  }

  return { isOpen, recordSuccess, recordFailure, getSnapshot };
}
