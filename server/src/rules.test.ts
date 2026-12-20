import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluate, loadRules, rulesSchema, type Rule } from './rules.js';
import type { Reading } from './types.js';

const rules = loadRules(fileURLToPath(new URL('../rules.json', import.meta.url)));
const NOW = new Date('2026-06-01T00:00:00Z');

const healthy: Reading = {
  id: 'GEN-001',
  type: 'generator',
  lat: 12.97,
  lng: 77.59,
  fuelPct: 80,
  lastServiceDate: '2026-05-01',
  faultCodes: [],
};
const run = (over: Partial<Reading>) => evaluate({ ...healthy, ...over }, rules, NOW);

describe('default rules', () => {
  it('healthy asset is OK', () => {
    expect(run({})).toEqual({ status: 'OK', reasons: [] });
  });

  it.each([
    [25, 'OK'],
    [24.9, 'Warning'],
    [10, 'Warning'],
    [9.9, 'Critical'],
    [0, 'Critical'],
  ])('fuel at %s percent is %s', (fuelPct, status) => {
    expect(run({ fuelPct }).status).toBe(status);
  });

  it('service exactly 90 days ago is OK, 91 days is Warning', () => {
    expect(run({ lastServiceDate: '2026-03-03' }).status).toBe('OK'); // 90 days before NOW
    expect(run({ lastServiceDate: '2026-03-02' })).toEqual({ status: 'Warning', reasons: ['service-overdue'] });
  });

  it('any fault code is Critical', () => {
    expect(run({ faultCodes: ['E42'] })).toEqual({ status: 'Critical', reasons: ['fault-present'] });
  });

  it('most severe status wins and every fired rule is reported', () => {
    expect(run({ fuelPct: 20, lastServiceDate: '2025-01-01', faultCodes: ['E1'] })).toEqual({
      status: 'Critical',
      reasons: ['fuel-low', 'service-overdue', 'fault-present'],
    });
  });
});

describe('configurable rules', () => {
  it('respects assetTypes', () => {
    const custom: Rule[] = [
      { id: 'radio-fuel', metric: 'fuelPct', op: 'lt', value: 50, status: 'Warning', assetTypes: ['radio'] },
    ];
    expect(evaluate({ ...healthy, fuelPct: 40 }, custom, NOW).status).toBe('OK');
    expect(evaluate({ ...healthy, type: 'radio', fuelPct: 40 }, custom, NOW).status).toBe('Warning');
  });

  it('rejects unknown metrics, bad statuses and duplicate ids', () => {
    const base = { id: 'x', metric: 'fuelPct', op: 'lt', value: 1, status: 'Warning' };
    expect(rulesSchema.safeParse([{ ...base, metric: 'speed' }]).success).toBe(false);
    expect(rulesSchema.safeParse([{ ...base, status: 'OK' }]).success).toBe(false);
    expect(rulesSchema.safeParse([base, base]).success).toBe(false);
    expect(rulesSchema.safeParse([base]).success).toBe(true);
  });
});
