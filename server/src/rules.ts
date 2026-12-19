import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { ASSET_TYPES, type Reading, type Status } from './types.js';

/** Values the rules can test. Each is derived from a reading. */
const METRICS = {
  fuelPct: (r: Reading) => r.fuelPct,
  daysSinceService: (r: Reading, now: Date) =>
    Math.floor((now.getTime() - Date.parse(r.lastServiceDate)) / 86_400_000),
  faultCount: (r: Reading) => r.faultCodes.length,
} satisfies Record<string, (r: Reading, now: Date) => number>;

const OPS = {
  lt: (a: number, b: number) => a < b,
  lte: (a: number, b: number) => a <= b,
  gt: (a: number, b: number) => a > b,
  gte: (a: number, b: number) => a >= b,
  eq: (a: number, b: number) => a === b,
};

export const ruleSchema = z.object({
  id: z.string().min(1),
  description: z.string().optional(),
  metric: z.enum(Object.keys(METRICS) as [keyof typeof METRICS]),
  op: z.enum(Object.keys(OPS) as [keyof typeof OPS]),
  value: z.number(),
  status: z.enum(['Warning', 'Critical']),
  /** Limit the rule to some asset types. Omit to apply to all. */
  assetTypes: z.array(z.enum(ASSET_TYPES)).optional(),
});
export type Rule = z.infer<typeof ruleSchema>;

export const rulesSchema = z
  .array(ruleSchema)
  .refine((rules) => new Set(rules.map((r) => r.id)).size === rules.length, 'rule ids must be unique');

/** Load and validate rules from a JSON file. Throws with a clear message on bad config. */
export function loadRules(path: string): Rule[] {
  const parsed = rulesSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) throw new Error(`Invalid rules file ${path}: ${parsed.error.message}`);
  return parsed.data;
}

const SEVERITY: Record<Status, number> = { OK: 0, Warning: 1, Critical: 2 };

/** Run every rule; the asset takes the most severe status that fired. */
export function evaluate(reading: Reading, rules: Rule[], now = new Date()): { status: Status; reasons: string[] } {
  let status: Status = 'OK';
  const reasons: string[] = [];
  for (const rule of rules) {
    if (rule.assetTypes && !rule.assetTypes.includes(reading.type)) continue;
    if (!OPS[rule.op](METRICS[rule.metric](reading, now), rule.value)) continue;
    reasons.push(rule.id);
    if (SEVERITY[rule.status] > SEVERITY[status]) status = rule.status;
  }
  return { status, reasons };
}
