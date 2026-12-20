import { describe, expect, it } from 'vitest';
import { hashPassword, LoginLimiter, verifyPassword } from './auth.js';
import { openDb, recomputeStatuses, saveAsset, listAudit } from './db.js';
import type { Rule } from './rules.js';

describe('password hashing', () => {
  it('verifies the right password only and salts each hash', () => {
    const hash = hashPassword('correct horse');
    expect(verifyPassword('correct horse', hash)).toBe(true);
    expect(verifyPassword('wrong horse', hash)).toBe(false);
    expect(hashPassword('correct horse')).not.toBe(hash);
    expect(verifyPassword('x', 'garbage')).toBe(false);
  });
});

describe('LoginLimiter', () => {
  it('blocks after max failures and resets on success', () => {
    const limiter = new LoginLimiter(2, 60_000);
    limiter.fail('a');
    expect(limiter.blocked('a')).toBe(false);
    limiter.fail('a');
    expect(limiter.blocked('a')).toBe(true);
    expect(limiter.blocked('b')).toBe(false);
    limiter.reset('a');
    expect(limiter.blocked('a')).toBe(false);
  });
});

describe('recomputeStatuses', () => {
  it('updates statuses that changed with time and audits them as system', () => {
    const db = openDb(':memory:');
    const rules: Rule[] = [{ id: 'old', metric: 'daysSinceService', op: 'gt', value: 90, status: 'Warning' }];
    const reading = { id: 'G1', type: 'generator' as const, lat: 0, lng: 0, fuelPct: 50, lastServiceDate: '2026-01-01', faultCodes: [] };
    saveAsset(db, reading, rules, new Date('2026-02-01'));
    expect(recomputeStatuses(db, rules, new Date('2026-02-02'))).toBe(0);
    expect(recomputeStatuses(db, rules, new Date('2026-06-01'))).toBe(1);
    expect(listAudit(db, { limit: 10 })).toMatchObject([
      { actor: 'system', action: 'asset.status', entityId: 'G1', after: { status: 'Warning' } },
    ]);
  });
});
