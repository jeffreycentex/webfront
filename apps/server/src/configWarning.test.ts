import { describe, expect, it } from 'vitest';
import { proxyTrustWarning } from './config.js';
import { LoginLimiter } from './features/auth/rateLimit.js';

describe('TRUST_PROXY startup warning', () => {
  it('warns only when trusting X-Forwarded-For on a non-loopback address', () => {
    expect(proxyTrustWarning({ host: '127.0.0.1', trustProxy: true })).toBeNull();
    expect(proxyTrustWarning({ host: '::1', trustProxy: true })).toBeNull();
    expect(proxyTrustWarning({ host: '0.0.0.0', trustProxy: false })).toBeNull();
    expect(proxyTrustWarning({ host: '0.0.0.0', trustProxy: true })).toMatch(/TRUST_PROXY/);
  });
});

describe('LoginLimiter.abandon', () => {
  it('takes back the counted attempt without forgetting earlier failures', () => {
    const limits = {
      perIp: { threshold: 0, baseMs: 1000, maxMs: 60_000, decayMs: 3_600_000 },
      global: { threshold: 100, baseMs: 1000, maxMs: 60_000, decayMs: 3_600_000 },
    };
    const lim = new LoginLimiter(limits, () => 0);
    lim.begin('1.2.3.4'); // a real wrong password
    lim.begin('1.2.3.4'); // the hasher was busy
    lim.abandon('1.2.3.4');
    const afterAbandon = lim.retryAfterMs('1.2.3.4');
    const ref = new LoginLimiter(limits, () => 0);
    ref.begin('1.2.3.4');
    expect(afterAbandon).toBe(ref.retryAfterMs('1.2.3.4'));
    ref.begin('1.2.3.4');
    expect(afterAbandon).toBeLessThan(ref.retryAfterMs('1.2.3.4')); // two would count more
  });
});
