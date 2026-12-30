import ICAL from './vendor/ical.js';
import { assignPerson, dayKey, dayNumber, expandCalendar } from './calendar.js';
import { iconFor } from './icons.js';
import { WHO } from './who.js';

const $ = (id) => document.getElementById(id);
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const COLOURS = ['#cfe3ff', '#ffd9a8', '#c9efd2', '#e6d8fb', '#ffd3dc', '#c5ecee'];
const DISHES = ['Nudeln', 'Suppe', 'Wraps', 'Pfannkuchen', 'Pizza', 'Fisch mit Reis', 'Curry', 'Salat', 'Kartoffelpüree', 'Omelett', 'Pommes', 'Reste'];
const CACHE = 'family-planner-last-seen';

let config = { people: [], timeZone: 'Europe/Amsterdam' };
let events = {};          // day -> events
let dinners = {};
let days = {};            // day -> who the kids are with
let failed = [];          // people whose calendar did not load
let offline = false;
let unsaved = false;
let selected = null;      // day number shown
let only = null;          // person picked at the top
let editing = null;       // day whose dinner is open
let lastToday = null;
let notesTimer = null;

const today = () => dayNumber(new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
const weekday = (n) => (((n + 3) % 7) + 7) % 7; // 1 January 1970 was a Thursday
const date = (n) => new Date(n * 86400000);
const monthOf = (n) => date(n).getUTCMonth();
const short = (n) => `${date(n).getUTCDate()}.\u00a0${MONTHS[monthOf(n)].slice(0, 3)}`;
const long = (n) => `${DAYS[weekday(n)]}, ${date(n).getUTCDate()}. ${MONTHS[monthOf(n)]}`;
const firstOf = (year, month) => Date.UTC(year, month, 1) / 86400000;
const colour = (person) => COLOURS[person % COLOURS.length];

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'onclick') node.addEventListener('click', v);
    else if (k === 'colour') node.style.setProperty('--c', v);
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}
function icon(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', path);
  svg.append(p);
  return svg;
}

function face(shapes) {
  const svg = icon('');
  svg.replaceChildren(...shapes.map(([d, fill, stroke]) => {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    for (const [k, v] of Object.entries({ d, fill, stroke: stroke || 'none' })) p.setAttribute(k, v);
    return p;
  }));
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('class', 'face');
  return svg;
}
// One colour, or an equal slanted band for each.
function blend(list) {
  if (list.length === 1) return list[0].colour;
  const step = 100 / list.length;
  return `linear-gradient(105deg, ${list.map((w, i) => `${w.colour} ${i * step}% ${(i + 1) * step}%`).join(', ')})`;
}

class ApiError extends Error {
  constructor(status, body) { super(body.error || 'failed'); this.status = status; this.body = body; }
}
async function api(path, method = 'GET', body) {
  const res = await fetch('/api/' + path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body)
  });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  return res.headers.get('Content-Type').startsWith('text/calendar') ? res.text() : res.json();
}

function gate(error) {
  if (error.status === 401) show('login');
  else if (error.body?.error === 'setup') show('setup');
  else return false;
  return true;
}
function show(id) {
  for (const part of ['login', 'setup', 'planner']) $(part).hidden = part !== id;
}

function isFamily(e) { return /^(alle|everyone|family|iedereen|familie|gezin|allemaal|samen)$/i.test(config.people[e.person]?.name || ''); }
const eventsOn = (n) => events[dayKey(n)] || [];

function render() {
  const now = today(), monday = selected - weekday(selected), sunday = monday + 6;
  const thursday = monday + 3;
  const weekNo = 1 + Math.floor((thursday - firstOf(date(thursday).getUTCFullYear(), 0)) / 7);
  $('week-title').textContent = `Woche ${weekNo}, ${monthOf(monday) === monthOf(sunday) ? date(monday).getUTCDate() + '.' : short(monday)} – ${short(sunday)}`;
  $('current-week').hidden = now >= monday && now <= sunday;

  $('people').className = only === null ? '' : 'filtered';
  $('people').replaceChildren(...config.people.map((p, i) => el('button', {
    text: p.name, colour: colour(i), 'aria-pressed': String(only === i),
    onclick: () => { only = only === i ? null : i; render(); }
  })));

  const messages = [];
  if (offline) messages.push('Keine Verbindung. Du siehst den zuletzt geladenen Plan.');
  else if (!config.people.some((p) => p.calendar)) messages.push('Keine Kalenderadresse gefunden. Prüfe das Secret CALENDARS in Cloudflare und lade die Seite neu.');
  else if (failed.length) messages.push(`Kalender von ${failed.join(' und ')} konnte nicht geladen werden. Neuer Versuch in Kürze.`);
  if (unsaved) messages.push('Deine letzte Änderung wurde nicht gespeichert. Bitte versuche es noch einmal.');
  $('status').hidden = !messages.length;
  $('status').textContent = messages.join(' ');

  $('week').replaceChildren(...DAYS.map((day, i) => {
    const n = monday + i, dinner = dinners[dayKey(n)];
    return el('section', { class: n === now ? 'day now' : 'day', 'aria-label': long(n) },
      el('h3', { text: day.slice(0, 2) }, el('b', { text: date(n).getUTCDate() })),
      whoTile(n, day),
      el('div', { class: 'events' }, ...eventsOn(n).map((e) => {
        const picture = iconFor(e.title);
        return el('button', {
          class: only === null || e.person === only || isFamily(e) ? 'event' : 'event dim', colour: colour(e.person), onclick: () => openDetail(e, n)
        }, el('span', { text: e.time || 'Ganztags' }, ...(picture ? [icon(picture)] : [])), el('div', { text: e.title }));
      })),
      el('button', { class: 'dinner', 'aria-label': `Abendessen am ${day}: ${dinner || 'Gericht auswählen'}`, onclick: () => openDinner(n) },
        el('b', { text: 'Abendessen' }), el('span', { class: dinner ? '' : 'empty', text: dinner || '+ Wählen' })));
  }));

  const year = date(selected).getUTCFullYear(), month = monthOf(selected);
  $('month-title').textContent = `${MONTHS[month]} ${year}`;
  const first = firstOf(year, month), start = first - weekday(first);
  const count = Math.ceil((firstOf(year, month + 1) - start) / 7) * 7;
  // A dot marks what the whole family does. With no family calendar, it marks any event.
  const hasFamily = config.people.some((_, i) => isFamily({ person: i }));
  $('month').replaceChildren(...Array.from({ length: count }, (_, i) => {
    const n = start + i;
    const classes = [monthOf(n) !== month && 'out', n >= monday && n <= sunday && 'in-week', n === now && 'now',
      eventsOn(n).some((e) => !hasFamily || isFamily(e)) && 'busy'].filter(Boolean).join(' ');
    return el('button', { class: classes, text: date(n).getUTCDate(), 'aria-label': long(n), onclick: () => go(n) });
  }));
}

function whoTile(n, day) {
  const list = WHO.filter((w) => days[dayKey(n)]?.includes(w.id));
  const tile = el('button', {
    class: list.length ? 'who' : 'who empty', 'data-count': list.length, onclick: () => openWho(n),
    'aria-label': `${day}: ${list.map((w) => w.name).join(' und ') || 'auswählen, wer da ist'}`
  }, ...(list.length ? list.map((w) => face(w.face)) : ['+ Wer?']));
  if (list.length) tile.style.background = blend(list);
  return tile;
}

let loaded = null; // range of days read from the calendars
function go(n) {
  selected = n;
  render();
  if (loaded && (n < loaded.from + 45 || n > loaded.to - 45)) readCalendars();
}

const files = new Map(); // person -> calendar text
function readCalendars() {
  loaded = { from: selected - 200, to: selected + 400 };
  const next = {};
  for (const [person, text] of files) {
    let list;
    try {
      list = expandCalendar(ICAL, text, { from: dayKey(loaded.from), to: dayKey(loaded.to), timeZone: config.timeZone });
    } catch (error) {
      console.error('Calendar could not be read', error);
      if (!failed.includes(config.people[person].name)) failed.push(config.people[person].name);
      continue;
    }
    for (const e of list) (next[e.date] ??= []).push(assignPerson(e, config.people, person));
  }
  for (const list of Object.values(next)) list.sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.person - b.person);
  events = next;
  render();
}

function remember() {
  try {
    const near = Object.fromEntries(Object.entries(events).filter(([day]) => Math.abs(dayNumber(day) - today()) < 60));
    localStorage.setItem(CACHE, JSON.stringify({ config, events: near, dinners, days, notes: $('notes').value }));
  } catch { /* storage can be full or off */ }
}

async function refreshCalendars() {
  const missing = [];
  await Promise.all(config.people.map(async (p, i) => {
    if (!p.calendar) return;
    try { files.set(i, await api('calendar/' + i)); } catch (error) {
      if (error.status === 401) throw error;
      missing.push(p.name);
    }
  }));
  failed = missing;
  // Nothing loaded at all: keep what is on the screen.
  if (files.size || !missing.length) { readCalendars(); remember(); } else render();
}

let saving = 0, pending = 0;
let lastSave = Promise.resolve();
async function refreshState() {
  const before = saving;
  const state = await api('state');
  if (saving !== before || pending || notesTimer) return; // a change was made meanwhile
  dinners = state.dinners;
  days = state.days ?? {};
  if (document.activeElement !== $('notes')) $('notes').value = state.notes;
}

async function refresh(calendarsToo) {
  try {
    if (calendarsToo) {
      const next = await api('config');
      if (JSON.stringify(next) !== JSON.stringify(config)) { files.clear(); only = null; }
      config = next;
    }
    await refreshState();
    offline = false;
    selected ??= today();
    lastToday ??= today();
    show('planner');
    render();
    if (calendarsToo) await refreshCalendars();
    remember();
  } catch (error) {
    if (gate(error)) return;
    offline = true;
    if (selected !== null) render();
  }
}

async function save(path, body) {
  saving++;
  pending++;
  // One after the other, so that quick taps arrive in order.
  const sent = lastSave.then(() => api(path, 'PUT', body));
  lastSave = sent.catch(() => {});
  try { await sent; unsaved = false; remember(); } catch (error) {
    if (gate(error)) return;
    unsaved = true;
  } finally { pending--; }
  render();
}

function openDetail(e, n) {
  $('detail').style.setProperty('--c', colour(e.person));
  $('detail-title').textContent = e.title;
  $('detail-when').textContent = `${long(n)}, ${e.time ? e.time + (e.end ? ' bis ' + e.end : '') + ' Uhr' : 'ganztags'}`;
  $('detail-where').textContent = e.location;
  $('detail-who').textContent = config.people[e.person]?.name || '';
  $('detail').showModal();
}
function openWho(n) {
  const day = dayKey(n);
  $('who-title').textContent = `Wer ist am ${DAYS[weekday(n)]} da?`;
  $('who-list').replaceChildren(...WHO.map((w) => {
    const box = el('input', { type: 'checkbox', id: 'who-' + w.id });
    box.checked = Boolean(days[day]?.includes(w.id));
    box.addEventListener('change', () => {
      const who = WHO.map((x) => x.id).filter((id) => $('who-' + id).checked);
      if (who.length) days[day] = who; else delete days[day];
      render();
      save('day/' + day, { who });
    });
    return el('label', { colour: w.colour }, face(w.face), el('b', { text: w.name }), box);
  }));
  $('who').showModal();
}
function openDinner(n) {
  editing = n;
  const current = dinners[dayKey(n)];
  // What you ate lately comes first, then the standard list.
  const used = Object.keys(dinners).sort().reverse().map((d) => dinners[d]);
  const dishes = [...new Map([...used.slice(0, 40), ...DISHES].map((d) => [d.toLowerCase(), d])).values()].slice(0, 16);
  $('dinner-title').textContent = `Abendessen am ${DAYS[weekday(n)]}`;
  $('dishes').replaceChildren(...dishes.map((d) => el('button', { text: d, 'aria-pressed': String(d === current), onclick: () => setDinner(d) })));
  $('own-dish').value = '';
  $('dinner').showModal();
}
function setDinner(name) {
  const day = dayKey(editing);
  if (name) dinners[day] = name; else delete dinners[day];
  $('dinner').close();
  render();
  save('dinner/' + day, { name });
}

$('login').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('login-error').textContent = '';
  try {
    await api('login', 'POST', { password: $('password').value });
    $('password').value = '';
    await refresh(true);
  } catch (error) {
    $('login-error').textContent = error.status === 401 ? 'Das Passwort stimmt nicht.'
      : error.status === 429 ? 'Zu viele Versuche. Warte 15 Minuten.' : 'Der Planer ist nicht erreichbar. Versuche es noch einmal.';
  }
});
$('own').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = $('own-dish').value.trim();
  if (name) setDinner(name);
});
$('clear-dinner').addEventListener('click', () => setDinner(''));
$('notes').addEventListener('input', () => {
  clearTimeout(notesTimer);
  notesTimer = setTimeout(() => { notesTimer = null; save('notes', { text: $('notes').value }); }, 700);
});
$('prev-week').addEventListener('click', () => go(selected - 7));
$('next-week').addEventListener('click', () => go(selected + 7));
$('current-week').addEventListener('click', () => go(today()));
const shiftMonth = (by) => go(firstOf(date(selected).getUTCFullYear(), monthOf(selected) + by));
$('prev-month').addEventListener('click', () => shiftMonth(-1));
$('next-month').addEventListener('click', () => shiftMonth(1));
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target.closest('[data-close]')) dialog.close();
  });
}

try {
  const seen = JSON.parse(localStorage.getItem(CACHE));
  if (seen) {
    ({ config, events, dinners, days = {} } = seen);
    $('notes').value = seen.notes;
    selected = lastToday = today();
    show('planner');
    render();
  }
} catch { /* start empty */ }
await refresh(true);

setInterval(() => { if (!document.hidden && !$('planner').hidden) refresh(false); }, 60_000);
setInterval(() => { if (!document.hidden && !$('planner').hidden) refresh(true); }, 5 * 60_000);
setInterval(() => {
  if (selected === null || today() === lastToday) return;
  if (selected === lastToday) selected = today(); // a screen left on today follows the date
  lastToday = today();
  render();
}, 20_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('planner').hidden) refresh(true); });
