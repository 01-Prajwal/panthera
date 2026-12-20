import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { loadRules } from './rules.js';

const rules = loadRules(fileURLToPath(new URL('../rules.json', import.meta.url)));
const server = createApp({ db: openDb(':memory:'), rules }).listen(0);
let base = '';
beforeAll(() => {
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => {
  server.close();
});

const call = (method: string, path: string, body?: unknown) =>
  fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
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

describe('assets API', () => {
  it('creates an asset and computes its status', async () => {
    const res = await call('POST', '/assets', reading);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: 'VEH-001', status: 'OK', reasons: [] });
  });

  it('rejects a duplicate create with 409', async () => {
    expect((await call('POST', '/assets', reading)).status).toBe(409);
  });

  it('updates an asset and re-evaluates status', async () => {
    const { id: _id, ...body } = reading;
    const res = await call('PUT', '/assets/VEH-001', { ...body, fuelPct: 5 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'Critical', reasons: ['fuel-critical', 'fuel-low'] });
  });

  it('returns 404 when updating a missing asset', async () => {
    const { id: _id, ...body } = reading;
    expect((await call('PUT', '/assets/NOPE', body)).status).toBe(404);
  });

  it('filters by status and type', async () => {
    await call('POST', '/assets', { ...reading, id: 'RAD-001', type: 'radio' });
    const critical = await (await call('GET', '/assets?status=Critical')).json();
    expect(critical.map((a: { id: string }) => a.id)).toEqual(['VEH-001']);
    const radios = await (await call('GET', '/assets?type=radio')).json();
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
    expect((await call('POST', '/assets', { ...reading, id: 'NEW-1', ...over })).status).toBe(400);
  });

  it('rejects a bad filter and malformed JSON with 400', async () => {
    expect((await call('GET', '/assets?status=Bad')).status).toBe(400);
    const res = await fetch(base + '/assets', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    });
    expect(res.status).toBe(400);
  });
});
