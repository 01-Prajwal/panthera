import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readingSchema } from './app.js';
import { evaluate, loadRules } from './rules.js';
import { generateAssets } from './seed.js';

const rules = loadRules(fileURLToPath(new URL('../rules.json', import.meta.url)));

describe('generateAssets', () => {
  const assets = generateAssets(50);

  it('makes 50 valid assets with unique ids', () => {
    expect(assets).toHaveLength(50);
    expect(new Set(assets.map((a) => a.id)).size).toBe(50);
    for (const a of assets) expect(readingSchema.safeParse(a).success).toBe(true);
  });

  it('is deterministic for the same seed', () => {
    const today = new Date('2026-06-01');
    expect(generateAssets(50, 42, today)).toEqual(generateAssets(50, 42, today));
  });

  it('covers every type and every status', () => {
    expect(new Set(assets.map((a) => a.type))).toEqual(new Set(['vehicle', 'generator', 'radio']));
    expect(new Set(assets.map((a) => evaluate(a, rules).status))).toEqual(new Set(['OK', 'Warning', 'Critical']));
  });
});
