import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Db } from './db.js';

export const ROLES = ['viewer', 'operator'] as const;
export type Role = (typeof ROLES)[number];

export interface User {
  id: number;
  username: string;
  role: Role;
}

const SESSION_HOURS = 8;
const KEY_LEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(password, salt, KEY_LEN).toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  return timingSafeEqual(scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length), expected);
}

// Checked when the username does not exist, so a wrong username takes as long as a wrong password.
const DUMMY_HASH = hashPassword(randomBytes(16).toString('hex'));

export function createUser(db: Db, username: string, password: string, role: Role): void {
  if (password.length < 8) throw new Error('password must be at least 8 characters');
  db.prepare(
    `INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)
     ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash, role = excluded.role`,
  ).run(username, hashPassword(password), role);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Returns a bearer token, or undefined if the credentials are wrong. */
export function login(db: Db, username: string, password: string): { token: string; user: User } | undefined {
  const row = db.prepare('SELECT id, username, role, password_hash FROM users WHERE username = ?').get(username) as
    | (User & { password_hash: string })
    | undefined;
  const ok = verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) return undefined;

  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_HOURS * 3_600_000).toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), row.id, expires);
  return { token, user: { id: row.id, username: row.username, role: row.role } };
}

export function userForToken(db: Db, token: string): User | undefined {
  return db
    .prepare(
      `SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(sha256(token), new Date().toISOString()) as User | undefined;
}

export function logout(db: Db, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

/**
 * Blocks a username after 5 failed logins in 15 minutes.
 * shortcut: in-memory, so it resets on restart and is per process; move to the DB or Redis when running several instances.
 */
export class LoginLimiter {
  private failures = new Map<string, number[]>();
  constructor(
    private max = 5,
    private windowMs = 15 * 60_000,
  ) {}
  private recent(key: string) {
    const cutoff = Date.now() - this.windowMs;
    const list = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length) this.failures.set(key, list);
    else this.failures.delete(key);
    return list;
  }
  blocked(key: string) {
    return this.recent(key).length >= this.max;
  }
  fail(key: string) {
    this.failures.set(key, [...this.recent(key), Date.now()]);
  }
  reset(key: string) {
    this.failures.delete(key);
  }
}
