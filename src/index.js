import { DurableObject } from 'cloudflare:workers';
import { cleanAddress, cleanName, freeColour, parseCalendars, photoBytes, readTodo, tomorrow, weekdayOf } from './config.js';
import { VERSION } from '../public/vendor/version.js';
import { isBirthdays, isEveryone, MAX_PEOPLE } from '../public/who.js';

const COOKIE = '__Host-session';
const YEAR = 60 * 60 * 24 * 365;
const DISHES = ['Curry', 'Pfannkuchen', 'Wraps'];
const MAX_DISHES = 200;
const MAX_TODOS = 200; // that are not done
const MAX_DONE = 20;
const MAX_ATTEMPTS = 10;
const ATTEMPT_WINDOW = 15 * 60 * 1000;
const MAX_PER_DAY = 4;

const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

async function sign(password) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode('family-planner-session-v1'));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Keeps dinners, whose day it is, to-dos, name tags with their calendar address, people with their photo and failed logins. There is one store for the whole family.
export class FamilyStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS dinners (date TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS dishes (name TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY, who TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY CHECK (id = 1), text TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS todos (id TEXT PRIMARY KEY, text TEXT NOT NULL, since TEXT NOT NULL, due TEXT, someday INTEGER NOT NULL DEFAULT 0, done TEXT);
      CREATE TABLE IF NOT EXISTS profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL, colour INTEGER NOT NULL, rev INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS who (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, name TEXT NOT NULL, colour INTEGER NOT NULL, photo TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS normal_weeks (since TEXT PRIMARY KEY, week TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, at INTEGER NOT NULL);
    `);
    // The first version kept a single week for all dates.
    this.sql.exec("INSERT INTO normal_weeks (since, week) SELECT '0000-01-01', value FROM settings WHERE name = 'normal_week' AND NOT EXISTS (SELECT 1 FROM normal_weeks)");
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('who') WHERE name = 'profile'").toArray().length) {
      this.sql.exec('ALTER TABLE who ADD COLUMN profile INTEGER'); // the person's name tag, if they have one
    }
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('profiles') WHERE name = 'place'").toArray().length) {
      this.sql.exec('ALTER TABLE profiles ADD COLUMN place INTEGER NOT NULL DEFAULT 0'); // in the list, smallest first
      this.sql.exec('UPDATE profiles SET place = id');
      for (const p of this.profiles().filter((p) => isBirthdays(p.name))) this.placeTag(p.id, true);
    }
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('todos') WHERE name = 'doneAt'").toArray().length) {
      this.sql.exec('ALTER TABLE todos ADD COLUMN doneAt INTEGER'); // tells which was done last
    }
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('todos') WHERE name = 'place'").toArray().length) {
      this.sql.exec('ALTER TABLE todos ADD COLUMN place INTEGER'); // where someone dragged it, smallest first
    }
    // The to-dos used to have two parts, each with its own order. Now they are one list, which starts with the order of the first part.
    if (!this.has('one_list')) {
      this.sql.exec('UPDATE todos SET place = place + 1000 WHERE someday = 1 AND due IS NULL');
      this.set('one_list');
    }
    const isNew = !this.has('who');
    if (isNew) {
      this.sql.exec("INSERT INTO who (id, name, colour) VALUES ('mama', 'Mama', 0), ('papa', 'Papa', 1), ('kita', 'Kita', 2)");
      this.set('who');
    }
    // The CALENDARS secret fills the name tags once. After that, only the settings menu changes them.
    const first = this.has('own_profiles') ? [] : parseCalendars(env.CALENDARS);
    if (first.length) {
      first.forEach((p, i) => {
        const { id } = this.sql.exec('INSERT INTO profiles (name, url, colour) VALUES (?, ?, ?) RETURNING id', p.name, p.url, i).one();
        this.placeTag(id, isBirthdays(p.name));
      });
      this.set('own_profiles');
    }
    if (!this.has('joined')) {
      // Name tags and people used to be separate lists. Mama and Papa are the parents whose name tag has the same colour.
      if (!isNew) {
        this.sql.exec(`UPDATE who SET profile = (SELECT id FROM profiles p WHERE p.colour = who.colour AND NOT EXISTS (SELECT 1 FROM who w WHERE lower(w.name) = lower(p.name)))
          WHERE (id = 'mama' AND name = 'Mama' AND colour = 0) OR (id = 'papa' AND name = 'Papa' AND colour = 1)`);
      }
      this.joinPeople();
      this.set('joined');
    }
    // The list starts with three examples.
    if (!this.has('dishes')) {
      for (const name of DISHES) this.addDish(name);
      this.set('dishes');
    }
  }
  has(setting) {
    return this.sql.exec('SELECT 1 FROM settings WHERE name = ?', setting).toArray().length > 0;
  }
  set(setting) {
    this.sql.exec("INSERT INTO settings (name, value) VALUES (?, '1')", setting);
  }
  state() {
    return {
      who: this.who(),
      normals: this.normals(),
      normal: this.normals().at(-1).week, // for pages opened before the week had a start date
      dinners: Object.fromEntries(this.sql.exec('SELECT date, name FROM dinners').toArray().map((d) => [d.date, d.name])),
      dishes: this.dishes(),
      days: Object.fromEntries(this.sql.exec('SELECT date, who FROM days').toArray().map((d) => [d.date, d.who ? d.who.split(',') : []])),
      todos: this.todos(),
      // For pages opened before the to-dos took the place of the notes.
      notes: this.sql.exec('SELECT text FROM notes').toArray()[0]?.text ?? ''
    };
  }
  dishes() {
    return this.sql.exec('SELECT name FROM dishes').toArray().map((d) => d.name);
  }
  addDish(name) {
    const list = this.dishes();
    if (list.length < MAX_DISHES && !list.some((d) => d.toLowerCase() === name.toLowerCase())) this.sql.exec('INSERT INTO dishes (name) VALUES (?)', name);
  }
  // Days that already have the dish keep it.
  removeDish(name) {
    this.sql.exec('DELETE FROM dishes WHERE name = ?', name);
  }
  // A new dish joins the list.
  setDinner(date, name) {
    if (name) this.addDish(name);
    if (name) this.sql.exec('INSERT INTO dinners (date, name) VALUES (?1, ?2) ON CONFLICT (date) DO UPDATE SET name = ?2', date, name);
    else this.sql.exec('DELETE FROM dinners WHERE date = ?', date);
  }
  // Everyone with a name tag is a person who can be there on a day, with the same name and colour.
  joinPeople() {
    const tags = this.profiles().filter((p) => !isBirthdays(p.name)); // birthdays have no person and no colour
    for (const w of this.who()) {
      if (w.profile && !tags.some((p) => p.id === w.profile && !isEveryone(p.name))) this.sql.exec('UPDATE who SET profile = NULL WHERE id = ?', w.id);
    }
    for (const p of tags.filter((t) => !isEveryone(t.name))) {
      const list = this.who();
      const person = list.find((w) => w.profile === p.id) ?? list.find((w) => !w.profile && sameName(w.name, p.name));
      if (person) this.sql.exec('UPDATE who SET profile = ?, name = ?, colour = ? WHERE id = ?', p.id, p.name, p.colour, person.id);
      else this.addPerson(p.name, p.colour, '', p.id);
    }
    // People without a name tag make way for a tag with their colour.
    for (const w of this.who()) {
      const others = [...tags, ...this.who().filter((x) => x.id !== w.id)];
      if (!w.profile && others.some((x) => x.colour === w.colour)) this.sql.exec('UPDATE who SET colour = ? WHERE id = ?', freeColour(others), w.id);
    }
  }
  addPerson(name, colour, photo, profile) {
    const { seq } = this.sql.exec('INSERT INTO who (name, colour, photo, profile) VALUES (?, ?, ?, ?) RETURNING seq', name, colour, photo, profile).one();
    this.sql.exec("UPDATE who SET id = 'p' || seq WHERE seq = ?", seq);
    return 'p' + seq;
  }
  // All people, and the name tags that aren't a person. Birthdays don't count.
  everybody() {
    const list = this.who();
    return [...list, ...this.profiles().filter((p) => !isBirthdays(p.name) && !list.some((w) => w.profile === p.id))];
  }
  // photo is the version of the photo, or 0 without one. profile is the id of the name tag, if any.
  who() {
    return this.sql.exec("SELECT id, name, colour, profile, CASE photo WHEN '' THEN 0 ELSE rev END AS photo FROM who ORDER BY seq").toArray();
  }
  photo(id) {
    return this.sql.exec('SELECT photo FROM who WHERE id = ?', id).toArray()[0]?.photo;
  }
  // Days keep the id of a removed person. It is never used again, so nobody else shows up there.
  // Someone new is there on the given day at once.
  changeWho(action, id, name, photo, day) {
    const list = this.everybody(), old = this.who().find((w) => w.id === id);
    if (action !== 'add' && !old) return 'not_found';
    if (action === 'remove') {
      if (this.profiles().some((p) => p.id === old.profile && p.url)) return 'has_calendar';
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('DELETE FROM who WHERE id = ?', id);
        if (old.profile) this.sql.exec('DELETE FROM profiles WHERE id = ?', old.profile);
      });
      return '';
    }
    if (action === 'add' && list.length >= MAX_PEOPLE) return 'too_many';
    if (day && this.thereOn(day).length >= MAX_PER_DAY) return 'day_full';
    if (list.some((w) => w.id !== id && sameName(w.name, name))) return 'same_name';
    if (action === 'add') {
      const added = this.addPerson(name, freeColour(list), photo ?? '', null);
      if (day) this.setDay(day, [...this.thereOn(day), added]);
    } else {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('UPDATE who SET name = ?1, photo = COALESCE(?2, photo), rev = rev + (?2 IS NOT NULL) WHERE id = ?3', name, photo ?? null, id);
        if (old.profile && old.name !== name) {
          this.sql.exec('UPDATE profiles SET name = ?, rev = rev + 1 WHERE id = ?', name, old.profile);
          this.joinPeople();
        }
      });
    }
    return '';
  }
  known(wanted) {
    return this.who().map((w) => w.id).filter((id) => wanted.includes(id));
  }
  // Who is there on each weekday, Monday first, unless a day has its own choice. Each week counts from its date on.
  normals() {
    const list = this.sql.exec('SELECT since, week FROM normal_weeks ORDER BY since').toArray();
    return [{ since: '', week: [[], [], [], [], [], [], []] }, ...list.map((n) => ({ since: n.since, week: JSON.parse(n.week) }))];
  }
  thereOn(date) {
    const own = this.sql.exec('SELECT who FROM days WHERE date = ?', date).toArray()[0];
    return this.known(own ? own.who.split(',') : this.normals().findLast((n) => n.since <= date).week[weekdayOf(date)]);
  }
  // Days from before there was a limit can only get smaller.
  fits(wanted, now) {
    const ids = this.known(wanted);
    return ids.length <= MAX_PER_DAY || ids.every((id) => now.includes(id));
  }
  // Counts from the given day. Later days with their own choice keep it, unless it was the same as the old normal week.
  setNormal(week, since) {
    const before = this.normals().at(-1).week;
    if (!week.every((ids, i) => this.fits(ids, before[i]))) return 'day_full';
    const old = before.map((ids) => this.known(ids).join(','));
    this.ctx.storage.transactionSync(() => {
      for (const { date, who } of this.sql.exec('SELECT date, who FROM days WHERE date >= ?', since).toArray()) {
        if (this.known(who.split(',')).join(',') === old[weekdayOf(date)]) this.setDay(date, null);
      }
      this.sql.exec('INSERT INTO normal_weeks (since, week) VALUES (?1, ?2) ON CONFLICT (since) DO UPDATE SET week = ?2',
        since, JSON.stringify(week.map((ids) => this.known(ids))));
    });
    return '';
  }
  // An empty list is a choice too: nobody. null makes the day follow the normal week again.
  setDay(date, wanted) {
    if (wanted && !this.fits(wanted, this.thereOn(date))) return 'day_full';
    if (wanted) this.sql.exec('INSERT INTO days (date, who) VALUES (?1, ?2) ON CONFLICT (date) DO UPDATE SET who = ?2', date, this.known(wanted).join(','));
    else this.sql.exec('DELETE FROM days WHERE date = ?', date);
    return '';
  }
  // Dates are written as 2027-01-31.
  todos() {
    return this.sql.exec('SELECT id, text, since, due, someday, done, doneAt, place FROM todos').toArray().map((t) => ({ ...t, someday: Boolean(t.someday) }));
  }
  // Changes only the given fields, so that two people can change the same to-do. One that was deleted meanwhile stays deleted.
  changeTodo(id, { isNew, gone, ...fields }) {
    if (gone) this.sql.exec('DELETE FROM todos WHERE id = ?', id);
    else if (isNew && this.sql.exec('SELECT COUNT(*) AS n FROM todos WHERE id <> ? AND done IS NULL', id).one().n >= MAX_TODOS) return 'too_many';
    else {
      if (isNew) this.sql.exec('INSERT OR IGNORE INTO todos (id, text, since) VALUES (?, ?, ?)', id, fields.text, fields.since);
      if ('someday' in fields) fields.someday = Number(fields.someday);
      for (const name of ['text', 'since', 'due', 'someday', 'done']) {
        if (name in fields) this.sql.exec(`UPDATE todos SET ${name} = ? WHERE id = ?`, fields[name], id);
      }
      // With another deadline, it goes by date again.
      if ('due' in fields || 'someday' in fields) this.sql.exec('UPDATE todos SET place = NULL WHERE id = ?', id);
      // The last ones that were done stay, a new one takes the place of the oldest.
      if ('done' in fields) {
        this.sql.exec('UPDATE todos SET doneAt = ? WHERE id = ?', fields.done && Date.now(), id);
        this.sql.exec('DELETE FROM todos WHERE done IS NOT NULL AND id NOT IN (SELECT id FROM todos WHERE done IS NOT NULL ORDER BY doneAt DESC, done DESC LIMIT ?)', MAX_DONE);
      }
    }
    return '';
  }
  orderTodos(ids) {
    this.ctx.storage.transactionSync(() => ids.forEach((id, i) => this.sql.exec('UPDATE todos SET place = ? WHERE id = ?', i, id)));
  }
  setNotes(text) {
    this.sql.exec('INSERT INTO notes (id, text) VALUES (1, ?1) ON CONFLICT (id) DO UPDATE SET text = ?1', text);
  }
  profiles() {
    return this.sql.exec('SELECT id, name, url, colour, rev FROM profiles ORDER BY place, id').toArray();
  }
  placeTag(id, first) {
    const { least, most } = this.sql.exec('SELECT MIN(place) AS least, MAX(place) AS most FROM profiles WHERE id <> ?', id).one();
    this.sql.exec('UPDATE profiles SET place = ? WHERE id = ?', first ? (least ?? 1) - 1 : (most ?? 0) + 1, id);
  }
  // Name tags that aren't in the list, because another device just added them, come last.
  orderProfiles(ids) {
    const now = this.profiles().map((p) => p.id);
    const order = [...new Set(ids.filter((id) => now.includes(id))), ...now.filter((id) => !ids.includes(id))];
    this.ctx.storage.transactionSync(() => order.forEach((id, i) => this.sql.exec('UPDATE profiles SET place = ? WHERE id = ?', i, id)));
  }
  // Without their name tag, a person stays as someone without a calendar, so their days and photo aren't lost.
  changeProfile(action, id, name, url) {
    const list = this.profiles(), people = this.who();
    const old = list.find((p) => p.id === id);
    if (action !== 'add' && !old) return 'not_found';
    const others = list.filter((p) => p !== old);
    const isNew = action !== 'remove' && !isBirthdays(name) && (action === 'add' || isBirthdays(old.name)); // takes a place and a colour
    // Someone without a name tag gets this one when it has their name.
    const person = action === 'remove' || isBirthdays(name) ? null : people.find((w) => !w.profile && sameName(w.name, name));
    if (action !== 'remove') {
      if (others.some((p) => sameName(p.name, name)) || (person && people.some((w) => w.profile === id))) return 'same_name';
      if (url && others.some((p) => p.url === url)) return 'same_link';
    }
    if (isNew && !person && this.everybody().length >= MAX_PEOPLE) return 'too_many';
    this.ctx.storage.transactionSync(() => {
      const colour = isNew ? person?.colour ?? freeColour(this.everybody()) : old?.colour ?? 0;
      if (action === 'remove') this.sql.exec('DELETE FROM profiles WHERE id = ?', id);
      else if (action === 'edit') this.sql.exec('UPDATE profiles SET name = ?, url = ?, colour = ?, rev = rev + 1 WHERE id = ?', name, url ?? old.url, colour, id);
      else id = this.sql.exec('INSERT INTO profiles (name, url, colour) VALUES (?, ?, ?) RETURNING id', name, url ?? '', colour).one().id;
      // Birthdays start at the top, other new names at the end.
      if (action === 'add' || (action === 'edit' && isBirthdays(name) && !isBirthdays(old.name))) this.placeTag(id, isBirthdays(name));
      if (!this.has('own_profiles')) this.set('own_profiles');
      this.joinPeople();
    });
    return '';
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

async function calendar(source) {
  if (!source?.url) return json({ error: 'not_found' }, 404);
  let upstream;
  try {
    upstream = await fetch(source.url, { cf: { cacheTtl: 30 }, signal: AbortSignal.timeout(15000) });
  } catch {
    return json({ error: 'calendar_unreachable' }, 502);
  }
  if (!upstream.ok) return json({ error: 'calendar_refused', status: upstream.status }, 502);
  // Passed on unread: long calendars are too much work for the free plan, so the browser reads them.
  return new Response(upstream.body, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

// Reads only the first bytes, to tell a calendar from any other page.
async function isCalendar(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok || !res.body) return false;
    const reader = res.body.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    return new TextDecoder().decode(value).trimStart().startsWith('BEGIN:VCALENDAR');
  } catch {
    return false;
  }
}

// Changes a name tag. Addresses go in, but are never sent back.
async function changeProfile(request, env, action, id) {
  let name, url;
  if (action !== 'remove') {
    const body = await request.json();
    if (typeof body.name !== 'string' || !['string', 'undefined'].includes(typeof body.url)) return json({ error: 'invalid' }, 400);
    name = cleanName(body.name);
    if (!name) return json({ error: 'bad_name' }, 400);
    if (body.url?.trim()) {
      url = cleanAddress(body.url);
      if (!url || !(await isCalendar(url))) return json({ error: 'bad_link' }, 400);
    }
  }
  const error = await store(env).changeProfile(action, id, name, url);
  return result(error);
}
const result = (error) => (error ? json({ error }, error === 'not_found' ? 404 : 409) : json({ ok: true }));

// Changes a person for the day tiles. Without a photo field the photo stays, an empty one removes it.
async function changeWho(request, env, action, id) {
  let name, photo, day;
  if (action !== 'remove') {
    const body = await request.json();
    if (typeof body.name !== 'string') return json({ error: 'invalid' }, 400);
    name = cleanName(body.name);
    if (!name) return json({ error: 'bad_name' }, 400);
    if (action === 'add') day = body.day;
    if (day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: 'invalid' }, 400);
    photo = body.photo;
    if (photo !== undefined && photo !== '' && !photoBytes(photo)) return json({ error: 'bad_photo' }, 400);
  }
  return result(await store(env).changeWho(action, id, name, photo, day));
}

const isList = (list) => Array.isArray(list) && list.every((w) => typeof w === 'string');

async function api(request, env, path) {
  const route = `${request.method} ${path}`;
  if (!env.FAMILY_PASSWORD) return json({ error: 'setup', missing: 'FAMILY_PASSWORD' }, 503);
  if (request.method !== 'GET' && request.headers.get('Origin') !== new URL(request.url).origin) {
    return json({ error: 'wrong_origin' }, 403);
  }
  if (route === 'POST /api/login') return login(request, env);
  if (!(await signedIn(request, env))) return json({ error: 'signed_out' }, 401);

  if (route === 'GET /api/config') {
    return json({
      version: VERSION,
      timeZone: env.TIME_ZONE || 'Europe/Amsterdam',
      people: (await store(env).profiles()).map(({ id, name, url, colour, rev }) => ({ id, name, calendar: Boolean(url), colour, rev }))
    });
  }
  // By place in the list: for pages that were opened before tags had an id.
  const cal = route.match(/^GET \/api\/calendar\/(\d+)$/);
  if (cal) return calendar((await store(env).profiles())[Number(cal[1])]);
  const profile = path.match(/^\/api\/profiles\/(\d+)(\/calendar)?$/);
  if (profile) {
    const id = Number(profile[1]);
    if (profile[2] && request.method === 'GET') return calendar((await store(env).profiles()).find((p) => p.id === id));
    if (!profile[2] && request.method === 'PUT') return changeProfile(request, env, 'edit', id);
    if (!profile[2] && request.method === 'DELETE') return changeProfile(request, env, 'remove', id);
  }
  if (route === 'PUT /api/profiles/order') {
    const { ids } = await request.json();
    if (!Array.isArray(ids) || ids.length > 100 || !ids.every(Number.isInteger)) return json({ error: 'invalid' }, 400);
    await store(env).orderProfiles(ids);
    return json({ ok: true });
  }
  if (route === 'POST /api/profiles') return changeProfile(request, env, 'add');

  const person = path.match(/^\/api\/who\/(\w+)(\/photo)?$/);
  if (person) {
    if (person[2] && request.method === 'GET') {
      const bytes = photoBytes(await store(env).photo(person[1]));
      if (!bytes) return json({ error: 'not_found' }, 404);
      return new Response(bytes, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
    }
    if (!person[2] && request.method === 'PUT') return changeWho(request, env, 'edit', person[1]);
    if (!person[2] && request.method === 'DELETE') return changeWho(request, env, 'remove', person[1]);
  }
  if (route === 'POST /api/who') return changeWho(request, env, 'add');

  if (route === 'GET /api/state') return json(await store(env).state());
  const dinner = route.match(/^PUT \/api\/dinner\/(\d{4}-\d{2}-\d{2})$/);
  if (dinner) {
    const { name } = await request.json();
    if (typeof name !== 'string' || name.length > 60) return json({ error: 'invalid' }, 400);
    await store(env).setDinner(dinner[1], name.trim());
    return json({ ok: true });
  }
  if (route === 'PUT /api/dish') {
    const { name, listed } = await request.json();
    if (typeof name !== 'string' || !name.trim() || name.length > 60 || typeof listed !== 'boolean') return json({ error: 'invalid' }, 400);
    await (listed ? store(env).addDish(name.trim()) : store(env).removeDish(name));
    return json({ ok: true });
  }
  const day = route.match(/^PUT \/api\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (day) {
    const { who } = await request.json();
    if (who !== null && !isList(who)) return json({ error: 'invalid' }, 400);
    return result(await store(env).setDay(day[1], who));
  }
  if (route === 'PUT /api/normal') {
    const { week } = await request.json();
    if (!Array.isArray(week) || week.length !== 7 || !week.every(isList)) return json({ error: 'invalid' }, 400);
    return result(await store(env).setNormal(week, tomorrow(env.TIME_ZONE || 'Europe/Amsterdam')));
  }
  if (route === 'PUT /api/todos/order') {
    const { ids } = await request.json();
    if (!Array.isArray(ids) || ids.length > MAX_TODOS + MAX_DONE || !ids.every((id) => typeof id === 'string')) return json({ error: 'invalid' }, 400);
    await store(env).orderTodos(ids);
    return json({ ok: true });
  }
  const todo = route.match(/^PUT \/api\/todo\/([\w-]{1,40})$/);
  if (todo) {
    const change = readTodo(await request.json());
    if (!change) return json({ error: 'invalid' }, 400);
    return result(await store(env).changeTodo(todo[1], change));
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
