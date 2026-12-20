import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { createUser } from './auth.js';
import { openDb } from './db.js';
import { loadRules } from './rules.js';

const rules = loadRules(fileURLToPath(new URL('../rules.json', import.meta.url)));
const db = openDb(':memory:');
createUser(db, 'olive', 'operator-pass', 'operator');
createUser(db, 'victor', 'viewer-pass', 'viewer');
const server = createApp({ db, rules }).listen(0);

let base = '';
let operator = '';
let viewer = '';

const call = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const loginAs = async (username: string, password: string) =>
  ((await (await call('POST', '/auth/login', { username, password })).json()) as { token: string }).token;

beforeAll(async () => {
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
  operator = await loginAs('olive', 'operator-pass');
  viewer = await loginAs('victor', 'viewer-pass');
});
afterAll(() => {
  server.close();
});

const today = new Date().toISOString().slice(0, 10);
const reading = {
  id: 'VEH-001',
  type: 'vehicle',
  lat: 18.52,
  lng: 73.85,
  fuelPct: 60,
  lastServiceDate: today,
  faultCodes: [],
};
const { id: _id, ...readingBody } = reading;

describe('security headers', () => {
  it('sends only the origin as Referer to other sites (map tiles need it)', async () => {
    const res = await call('GET', '/health');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('content-security-policy')).toContain('img-src');
  });
});

describe('auth and roles', () => {
  it('rejects a wrong password with 401 and the same message as an unknown user', async () => {
    const bad = await call('POST', '/auth/login', { username: 'olive', password: 'wrong-password' });
    const unknown = await call('POST', '/auth/login', { username: 'nobody', password: 'wrong-password' });
    expect(bad.status).toBe(401);
    expect(await bad.json()).toEqual(await unknown.json());
  });

  it('locks a username after 5 failed attempts', async () => {
    for (let i = 0; i < 5; i++) await call('POST', '/auth/login', { username: 'victim', password: 'nope' });
    expect((await call('POST', '/auth/login', { username: 'victim', password: 'nope' })).status).toBe(429);
  });

  it('requires a token for asset routes', async () => {
    expect((await call('GET', '/assets')).status).toBe(401);
    expect((await call('GET', '/assets', undefined, 'made-up-token')).status).toBe(401);
  });

  it('returns the current user', async () => {
    expect(await (await call('GET', '/me', undefined, viewer)).json()).toEqual({ username: 'victor', role: 'viewer' });
  });

  it('lets a viewer read but not write', async () => {
    expect((await call('GET', '/assets', undefined, viewer)).status).toBe(200);
    expect((await call('POST', '/assets', { ...reading, id: 'V-X' }, viewer)).status).toBe(403);
    expect((await call('PUT', '/assets/VEH-001', readingBody, viewer)).status).toBe(403);
    expect((await call('GET', '/audit', undefined, viewer)).status).toBe(403);
  });

  it('invalidates the token on logout', async () => {
    const token = await loginAs('victor', 'viewer-pass');
    expect((await call('POST', '/auth/logout', undefined, token)).status).toBe(204);
    expect((await call('GET', '/me', undefined, token)).status).toBe(401);
  });
});

describe('assets API', () => {
  it('creates an asset and computes its status', async () => {
    const res = await call('POST', '/assets', reading, operator);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: 'VEH-001', status: 'OK', reasons: [] });
  });

  it('rejects a duplicate create with 409', async () => {
    expect((await call('POST', '/assets', reading, operator)).status).toBe(409);
  });

  it('updates an asset and re-evaluates status', async () => {
    const res = await call('PUT', '/assets/VEH-001', { ...readingBody, fuelPct: 5 }, operator);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'Critical', reasons: ['fuel-critical', 'fuel-low'] });
  });

  it('returns 404 when updating a missing asset', async () => {
    expect((await call('PUT', '/assets/NOPE', readingBody, operator)).status).toBe(404);
  });

  it('filters by status and type', async () => {
    await call('POST', '/assets', { ...reading, id: 'RAD-001', type: 'radio' }, operator);
    const critical = await (await call('GET', '/assets?status=Critical', undefined, viewer)).json();
    expect(critical.map((a: { id: string }) => a.id)).toEqual(['VEH-001']);
    const radios = await (await call('GET', '/assets?type=radio', undefined, viewer)).json();
    expect(radios.map((a: { id: string }) => a.id)).toEqual(['RAD-001']);
  });

  it.each([
    ['fuel above 100', { fuelPct: 120 }],
    ['latitude out of range', { lat: 91 }],
    ['unknown type', { type: 'boat' }],
    ['bad date', { lastServiceDate: '01/02/2026' }],
    ['future service date', { lastServiceDate: '2999-01-01' }],
    ['unknown field', { extra: 1 }],
    ['bad id', { id: 'has spaces' }],
  ])('rejects %s with 400', async (_name, over) => {
    expect((await call('POST', '/assets', { ...reading, id: 'NEW-1', ...over }, operator)).status).toBe(400);
  });

  it('rejects a bad filter and malformed JSON with 400', async () => {
    expect((await call('GET', '/assets?status=Bad', undefined, viewer)).status).toBe(400);
    const res = await fetch(base + '/assets', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${operator}` },
      body: '{not json',
    });
    expect(res.status).toBe(400);
  });
});

describe('audit log', () => {
  it('records who changed what, with before and after', async () => {
    const entries = await (await call('GET', '/audit?entityId=VEH-001', undefined, operator)).json();
    expect(entries.map((e: { action: string }) => e.action)).toEqual(['asset.update', 'asset.create']);
    const [update] = entries;
    expect(update).toMatchObject({ actor: 'olive', entityId: 'VEH-001' });
    expect(update.before.fuelPct).toBe(60);
    expect(update.after.fuelPct).toBe(5);
    expect(Date.parse(update.at)).not.toBeNaN();
  });

  it('records logins and failed logins', async () => {
    const actions = (await (await call('GET', '/audit?limit=500', undefined, operator)).json()).map(
      (e: { action: string }) => e.action,
    );
    expect(actions).toContain('auth.login');
    expect(actions).toContain('auth.login_failed');
  });

  it('does not log rejected changes', async () => {
    await call('POST', '/assets', { ...reading, id: 'V-X' }, viewer); // 403
    expect(await (await call('GET', '/audit?entityId=V-X', undefined, operator)).json()).toEqual([]);
  });
});
