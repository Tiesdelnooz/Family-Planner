import { DurableObject } from 'cloudflare:workers';
import { parseCalendars } from './config.js';

const COOKIE = '__Host-session';
const YEAR = 60 * 60 * 24 * 365;
const MAX_ATTEMPTS = 10;
const ATTEMPT_WINDOW = 15 * 60 * 1000;

const WHO = ['mama', 'papa', 'kita'];

const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

async function sign(password) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode('family-planner-session-v1'));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Keeps dinners, whose day it is, notes and failed logins. There is one store for the whole family.
export class FamilyStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS dinners (date TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY, who TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY CHECK (id = 1), text TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, at INTEGER NOT NULL);
    `);
  }
  state() {
    return {
      dinners: Object.fromEntries(this.sql.exec('SELECT date, name FROM dinners').toArray().map((d) => [d.date, d.name])),
      days: Object.fromEntries(this.sql.exec('SELECT date, who FROM days').toArray().map((d) => [d.date, d.who.split(',')])),
      notes: this.sql.exec('SELECT text FROM notes').toArray()[0]?.text ?? ''
    };
  }
  setDinner(date, name) {
    if (name) this.sql.exec('INSERT INTO dinners (date, name) VALUES (?1, ?2) ON CONFLICT (date) DO UPDATE SET name = ?2', date, name);
    else this.sql.exec('DELETE FROM dinners WHERE date = ?', date);
  }
  setDay(date, who) {
    if (who.length) this.sql.exec('INSERT INTO days (date, who) VALUES (?1, ?2) ON CONFLICT (date) DO UPDATE SET who = ?2', date, who.join(','));
    else this.sql.exec('DELETE FROM days WHERE date = ?', date);
  }
  setNotes(text) {
    this.sql.exec('INSERT INTO notes (id, text) VALUES (1, ?1) ON CONFLICT (id) DO UPDATE SET text = ?1', text);
  }
  mayTry(ip) {
    this.sql.exec('DELETE FROM login_attempts WHERE at < ?', Date.now() - ATTEMPT_WINDOW);
    return this.sql.exec('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ?', ip).one().n < MAX_ATTEMPTS;
  }
  addAttempt(ip) {
    this.sql.exec('INSERT INTO login_attempts (ip, at) VALUES (?, ?)', ip, Date.now());
  }
}
const store = (env) => env.STORE.get(env.STORE.idFromName('family'));

async function login(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!(await store(env).mayTry(ip))) return json({ error: 'too_many_attempts' }, 429);

  const { password } = await request.json();
  const token = await sign(env.FAMILY_PASSWORD);
  if (typeof password !== 'string' || !password || !same(await sign(password), token)) {
    await store(env).addAttempt(ip);
    return json({ error: 'wrong_password' }, 401);
  }
  return json({ ok: true }, 200, {
    'Set-Cookie': `${COOKIE}=${token}; Path=/; Max-Age=${YEAR}; HttpOnly; Secure; SameSite=Lax`
  });
}

async function signedIn(request, env) {
  const cookie = (request.headers.get('Cookie') || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  return Boolean(cookie) && same(cookie.slice(COOKIE.length + 1), await sign(env.FAMILY_PASSWORD));
}

async function calendar(index, calendars) {
  const source = calendars[index];
  if (!source?.url) return json({ error: 'not_found' }, 404);
  let upstream;
  try {
    upstream = await fetch(source.url, { cf: { cacheTtl: 60 }, signal: AbortSignal.timeout(15000) });
  } catch {
    return json({ error: 'calendar_unreachable' }, 502);
  }
  if (!upstream.ok) return json({ error: 'calendar_refused', status: upstream.status }, 502);
  // Passed on unread: long calendars are too much work for the free plan, so the browser reads them.
  return new Response(upstream.body, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

async function api(request, env, path) {
  const route = `${request.method} ${path}`;
  if (!env.FAMILY_PASSWORD) return json({ error: 'setup', missing: 'FAMILY_PASSWORD' }, 503);
  if (request.method !== 'GET' && request.headers.get('Origin') !== new URL(request.url).origin) {
    return json({ error: 'wrong_origin' }, 403);
  }
  if (route === 'POST /api/login') return login(request, env);
  if (!(await signedIn(request, env))) return json({ error: 'signed_out' }, 401);

  const calendars = parseCalendars(env.CALENDARS);
  if (route === 'GET /api/config') {
    return json({
      timeZone: env.TIME_ZONE || 'Europe/Amsterdam',
      people: calendars.map(({ name, url }) => ({ name, calendar: Boolean(url) }))
    });
  }
  const cal = route.match(/^GET \/api\/calendar\/(\d+)$/);
  if (cal) return calendar(Number(cal[1]), calendars);

  if (route === 'GET /api/state') return json(await store(env).state());
  const dinner = route.match(/^PUT \/api\/dinner\/(\d{4}-\d{2}-\d{2})$/);
  if (dinner) {
    const { name } = await request.json();
    if (typeof name !== 'string' || name.length > 60) return json({ error: 'invalid' }, 400);
    await store(env).setDinner(dinner[1], name.trim());
    return json({ ok: true });
  }
  const day = route.match(/^PUT \/api\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (day) {
    const { who } = await request.json();
    if (!Array.isArray(who) || who.some((w) => !WHO.includes(w))) return json({ error: 'invalid' }, 400);
    await store(env).setDay(day[1], WHO.filter((w) => who.includes(w)));
    return json({ ok: true });
  }
  if (route === 'PUT /api/notes') {
    const { text } = await request.json();
    if (typeof text !== 'string' || text.length > 500) return json({ error: 'invalid' }, 400);
    await store(env).setNotes(text);
    return json({ ok: true });
  }
  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, pathname);
    } catch (error) {
      if (error instanceof SyntaxError) return json({ error: 'invalid' }, 400);
      console.error(error.message);
      return json({ error: 'server' }, 500);
    }
  }
};
