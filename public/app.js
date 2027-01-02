import ICAL from './vendor/ical.js';
import { VERSION } from './vendor/version.js';
import { assignPerson, birthday, dayKey, dayNumber, expandCalendar } from './calendar.js';
import { CAKE, iconFor } from './icons.js';
import { burst, confetti } from './confetti.js';
import { LATEST, NEWS, newsSince } from './news.js';
import { ageText, arrangeTodos, dateText, doneText, dueText, weekEnds } from './todos.js';
import { COLOURS, FACES, isBirthdays, isEveryone, MAX_PEOPLE, RINGS } from './who.js';

const $ = (id) => document.getElementById(id);
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const CACHE = 'family-planner-last-seen';
const NEWS_SEEN = 'family-planner-news-seen';

let config = { people: [], timeZone: 'Europe/Amsterdam' };
let events = {};          // day -> events
let dinners = {};
let dishes = [];          // what can be picked for dinner
let todos = [];           // shared by the family
let days = {};            // day -> who the kids are with
let normals = [{ since: '', week: [[], [], [], [], [], [], []] }]; // who is there on each weekday from a date on, unless the day has its own choice
let who = ['Mama', 'Papa', 'Kita'].map((name, i) => ({ id: name.toLowerCase(), name, colour: i, photo: 0 })); // people for the day tiles
let failed = [];          // people whose calendar did not load
let offline = false;
let refreshed = null;     // when all calendars last loaded
let unsaved = false;
let selected = null;      // day number shown
let only = null;          // person picked at the top
let editing = null;       // day whose dinner is open
let lastToday = null;

const today = () => dayNumber(new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
const weekday = (n) => (((n + 3) % 7) + 7) % 7; // 1 January 1970 was a Thursday
const date = (n) => new Date(n * 86400000);
const monthOf = (n) => date(n).getUTCMonth();
const short = (n) => `${date(n).getUTCDate()}.\u00a0${MONTHS[monthOf(n)].slice(0, 3)}`;
const long = (n) => `${DAYS[weekday(n)]}, ${date(n).getUTCDate()}. ${MONTHS[monthOf(n)]}`;
const firstOf = (year, month) => Date.UTC(year, month, 1) / 86400000;
const colour = (person) => isBirthday({ person }) ? '#f1f3f6' : COLOURS[(config.people[person]?.colour ?? person) % COLOURS.length];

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
// Their photo, else a drawn face, else the first letter.
function faceOf(w) {
  if (w.photo) return el('img', { class: 'face', alt: '', src: `/api/who/${w.id}/photo?v=${w.photo}` });
  const shapes = FACES[w.id];
  if (shapes) return face(shapes);
  const svg = face([]);
  const letter = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  for (const [k, v] of Object.entries({ x: 32, y: 44, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 700, fill: '#17212b', stroke: 'none' })) letter.setAttribute(k, v);
  letter.textContent = [...w.name.trim().toUpperCase()][0] ?? '?';
  svg.append(letter);
  return svg;
}
const whoColour = (w) => COLOURS[w.colour % COLOURS.length];
class ApiError extends Error {
  constructor(status, body) { super(body.error || 'failed'); this.status = status; this.body = body; }
}
async function api(path, method = 'GET', body) {
  const res = await fetch('/api/' + path, {
    signal: method === 'GET' ? AbortSignal.timeout(20_000) : undefined, // a screen that is always on must not wait forever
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

function isFamily(e) { return isEveryone(config.people[e.person]?.name || ''); }
function isBirthday(e) { return isBirthdays(config.people[e.person]?.name || ''); }
const eventsOn = (n) => events[dayKey(n)] || [];

function render() {
  const now = today(), monday = selected - weekday(selected), sunday = monday + 6;
  const thursday = monday + 3;
  const weekNo = 1 + Math.floor((thursday - firstOf(date(thursday).getUTCFullYear(), 0)) / 7);
  $('week-title').textContent = `Woche ${weekNo}, ${monthOf(monday) === monthOf(sunday) ? date(monday).getUTCDate() + '.' : short(monday)} – ${short(sunday)}`;
  $('current-week').hidden = now >= monday && now <= sunday;

  $('people').className = only === null ? '' : 'filtered';
  $('people').replaceChildren(...config.people.map((p, i) => isBirthday({ person: i }) ? '' : el('button', {
    colour: colour(i), 'aria-pressed': String(only === i),
    onclick: () => { only = only === i ? null : i; render(); }
  }, initials(i), p.name)));

  const messages = [];
  if (offline) messages.push('Keine Verbindung. Du siehst den zuletzt geladenen Plan.');
  else if (!config.people.some((p) => p.calendar)) messages.push('Noch kein Kalender verbunden. Tippe oben rechts auf die Einstellungen.');
  else if (failed.length) messages.push(`Kalender von ${failed.join(' und ')} konnte nicht geladen werden. Neuer Versuch in Kürze.`);
  if (unsaved) messages.push('Deine letzte Änderung wurde nicht gespeichert. Bitte versuche es noch einmal.');
  $('status').hidden = !messages.length;
  $('status').textContent = messages.join(' ');

  fillWeek($('week'), selected);
  $('month-title').textContent = `${MONTHS[monthOf(selected)]} ${date(selected).getUTCFullYear()}`;
  fillMonth($('month'), selected);
  listTodos();
}
// These two also draw the neighbour that comes into view while swiping.
function fillWeek(node, shown) {
  const now = today(), monday = shown - weekday(shown);
  // Today is wider than the other days.
  node.style.setProperty('--days', DAYS.map((_, i) => `minmax(0, ${monday + i === now ? 1.7 : 1}fr)`).join(' '));
  node.replaceChildren(...DAYS.map((day, i) => {
    const n = monday + i, dinner = dinners[dayKey(n)], isToday = n === now;
    return el('section', { class: isToday ? 'day now' : n < now ? 'day past' : 'day', 'aria-label': long(n) + (isToday ? ', heute' : '') },
      el('h3', {}, el('b', { class: 'full', text: day }), el('b', { class: 'short', text: day.slice(0, 2) }),
        el('span', {}, ...(n < now ? [icon(CHECK)] : []), String(date(n).getUTCDate()) + '.', ...(isToday ? [el('i', { text: ' ' + MONTHS[monthOf(n)] })] : []))),
      whoTile(n, day),
      el('div', { class: 'events' }, ...eventsOn(n).map((e) => eventCard(e, n, isToday))),
      el('button', { class: 'dinner', 'aria-label': `Abendessen am ${day}: ${dinner || 'Gericht auswählen'}`, onclick: () => openDinner(n) },
        el('span', {}, icon(POT), ...(isToday ? [el('i', { text: 'Abendessen' })] : [])), dish(dinner)));
  }));
}
function fillMonth(node, shown) {
  const now = today(), monday = shown - weekday(shown), sunday = monday + 6;
  const year = date(shown).getUTCFullYear(), month = monthOf(shown);
  const first = firstOf(year, month), start = first - weekday(first);
  const count = Math.ceil((firstOf(year, month + 1) - start) / 7) * 7;
  // A dot marks what the whole family does. With no family calendar, it marks any event.
  const hasFamily = config.people.some((p, i) => p.calendar && isFamily({ person: i }));
  node.replaceChildren(...Array.from({ length: count }, (_, i) => {
    const n = start + i;
    const classes = [monthOf(n) !== month && 'out', n >= monday && n <= sunday && 'in-week', n === now && 'now',
      eventsOn(n).some((e) => !hasFamily || isFamily(e)) && 'busy'].filter(Boolean).join(' ');
    return el('button', { class: classes, text: date(n).getUTCDate(), 'aria-label': long(n), onclick: () => go(n) });
  }));
}

const thereOn = (n) => days[dayKey(n)] ?? normals.findLast((x) => x.since <= dayKey(n)).week[weekday(n)];
// Daycare comes first in the day, whoever picks the kids up comes after it.
const peopleOn = (n) => who.filter((w) => thereOn(n).includes(w.id)).sort((a, b) => isDaycare(b) - isDaycare(a));
function whoTile(n, day) {
  const list = peopleOn(n);
  const names = list.map((w) => w.name);
  return el('button', {
    class: list.length ? 'who' : 'who empty', 'data-count': list.length, onclick: () => openWho(n),
    'aria-label': `${day}: ${list.length > 1 && isDaycare(list[0]) ? `${names[0]}, danach ${names.slice(1).join(' und ')}` : names.join(' und ') || 'auswählen, wer da ist'}`
  }, ...(list.length ? list.map((w) => {
    const node = faceOf(w);
    node.style.setProperty('--c', whoColour(w));
    node.style.setProperty('--ring', RINGS[w.colour % RINGS.length]);
    return node;
  }) : [el('span', { text: '+ Wer?' })]));
}
const isDaycare = (w) => w.id === 'kita' || /^(kita|kindergarten|krippe|tagesmutter|opvang|kdv|crèche|creche)$/i.test(w.name);

const CALENDAR = 'M4 6.500h16V20H4zM4 11h16M8.500 4v4M15.500 4v4';
const GRIP = 'M5 9h14M5 15h14';
const CROSS = 'M6 6l12 12M18 6L6 18';
const BACK = 'M14.500 5l-7 7 7 7';
const PLUS = 'M12 5v14M5 12h14';
const PENCIL = 'M4 20l1-4.500L16.500 4 20 7.500 8.500 19zM14 6.500l3.500 3.500';
const CAMERA = 'M4 8h3.500L9 5.500h6L16.500 8H20v11H4zM15.500 13a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0';
const CHECK = 'M5 12.500l4.500 4.500L19 7.500';
const POT = 'M4 10h16v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3zM2 10h20M9 6V4M12 6V3M15 6V4';
// The first letter in the person's colour, or two when someone else starts with the same one.
function initials(i) {
  const start = (p, length) => [...p.name.trim()].slice(0, length).join('');
  const p = config.people[i], one = start(p, 1).toUpperCase();
  const shared = config.people.some((x, j) => j !== i && !isBirthdays(x.name) && start(x, 1).toUpperCase() === one);
  return el('span', { class: 'initials', 'aria-hidden': 'true', colour: colour(i), text: shared ? one + start(p, 2).slice(one.length) : one });
}
// Only the small circle has the person's colour. There is room for a picture today, not in the narrow days.
function eventCard(e, n, isToday) {
  if (isBirthday(e) && !e.time) return birthdayCard(e, n);
  const p = config.people[e.person], picture = isToday && iconFor(e.title);
  return el('button', {
    class: only === null || e.person === only || isFamily(e) || isBirthday(e) ? 'event' : 'event dim',
    'aria-label': `${e.time || 'Ganztags'}, ${e.title}${p ? ', ' + p.name : ''}`, onclick: () => openDetail(e, n)
  }, el('span', {}, el('b', { class: e.time ? '' : 'all-day', text: e.time || 'Ganztags' }), ...(picture ? [icon(picture)] : []), ...(p ? [initials(e.person)] : [])), el('div', { text: e.title }));
}
function birthdayCard(e, n) {
  const cake = face(CAKE);
  cake.setAttribute('viewBox', '0 16 160 120');
  cake.setAttribute('class', 'cake');
  return el('button', { class: 'event birthday', 'aria-label': e.turns ? e.title : `Geburtstag: ${e.title}`, onclick: () => openDetail(e, n) },
    cake, el('div', {}, el('b', { text: e.name }), e.turns));
}
// Long words get smaller letters, so they fit beside each other in a narrow day.
function dish(name) {
  const node = el('strong', { class: name ? '' : 'empty', text: name || 'Noch offen' });
  node.style.setProperty('--longest', name ? Math.max(...name.split(/[\s-]+/).map((w) => w.length)) : 6);
  return node;
}

let loaded = null; // range of days read from the calendars
function go(n) {
  selected = n;
  render();
  if (loaded && (n < loaded.from + 45 || n > loaded.to - 45)) readCalendars();
}

// All-day items come first, in the order of the names in the settings. The others follow by time.
const inOrder = (a, b) => (a.time || '').localeCompare(b.time || '') || a.person - b.person;
// The same names in another order. Events and the filter know a person by their place in the list.
function arrange(people) {
  const place = config.people.map((p) => people.findIndex((x) => x.id === p.id));
  config = { ...config, people };
  for (const list of Object.values(events)) {
    for (const e of list) e.person = place[e.person] ?? e.person;
    list.sort(inOrder);
  }
  if (only !== null) only = place[only];
}

const files = new Map(); // id of the name tag -> calendar text
function readCalendars() {
  loaded = { from: selected - 200, to: selected + 400 };
  const next = {};
  for (const [id, text] of files) {
    const person = config.people.findIndex((p) => p.id === id);
    if (person < 0) continue;
    let list;
    try {
      list = expandCalendar(ICAL, text, { from: dayKey(loaded.from), to: dayKey(loaded.to), timeZone: config.timeZone });
    } catch (error) {
      console.error('Calendar could not be read', error);
      if (!failed.includes(config.people[person].name)) failed.push(config.people[person].name);
      continue;
    }
    const cakes = isBirthday({ person });
    for (const e of list) (next[e.date] ??= []).push(cakes ? birthday(e, person) : assignPerson(e, config.people, person));
  }
  for (const list of Object.values(next)) list.sort(inOrder);
  events = next;
  render();
}

function remember() {
  try {
    const near = Object.fromEntries(Object.entries(events).filter(([day]) => Math.abs(dayNumber(day) - today()) < 60));
    localStorage.setItem(CACHE, JSON.stringify({ config, events: near, dinners, dishes, days, who, normals, refreshed, todos }));
  } catch { /* storage can be full or off */ }
}

async function refreshCalendars() {
  const missing = [];
  let changed = !loaded || failed.length > 0;
  await Promise.all(config.people.map(async (p) => {
    if (!p.calendar) return;
    try {
      // Google can stamp each download with the time, which says nothing about changes.
      const text = (await api(`profiles/${p.id}/calendar`)).replace(/^DTSTAMP.*\r?\n/gm, '');
      if (files.get(p.id) !== text) { files.set(p.id, text); changed = true; }
    } catch (error) {
      if (error.status === 401) throw error;
      missing.push(p.name);
    }
  }));
  if (changed || missing.length) showCalendars(missing); // else the same as a minute ago
  if (!failed.length && config.people.some((p) => p.calendar)) refreshed = Date.now();
  showRefreshed();
}
function showCalendars(missing) {
  failed = missing;
  // Nothing loaded at all: keep what is on the screen.
  if (files.size || !missing.length) { readCalendars(); remember(); } else render();
}

// The time of the last refresh that worked, with the date when that was not today.
function showRefreshed() {
  $('refresh').hidden = !refreshed;
  if (!refreshed) return;
  const at = (options, locale = 'de') => new Intl.DateTimeFormat(locale, { timeZone: config.timeZone, ...options }).format(refreshed);
  const day = dayNumber(at({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA'));
  const text = (day === today() ? '' : short(day) + ', ') + at({ hour: '2-digit', minute: '2-digit' });
  $('refreshed').textContent = text;
  $('refresh').setAttribute('aria-label', `Kalender zuletzt aktualisiert: ${text}. Jetzt aktualisieren`);
}
$('refresh').addEventListener('click', async () => {
  $('refresh').classList.add('busy');
  // At least one full turn, so that a tap is always seen.
  await Promise.all([refresh(true), new Promise((done) => setTimeout(done, 800))]);
  $('refresh').classList.remove('busy');
});

// Shown when the planner online is newer than the one in this window.
$('update').addEventListener('click', async () => {
  $('update').disabled = true;
  unsaved = false;
  await lastSave;
  // Without internet, or with a change that could not be saved, this window stays as it is.
  const reachable = await api('config').then(() => true, () => false);
  if (reachable && !unsaved) location.reload();
  else $('update').disabled = false;
});

// What is new, once after a tap on "Update", and all versions from the settings.
let newsChecked = false;
function showNewsOnce() {
  if (newsChecked) return;
  newsChecked = true;
  try {
    // A device from before there was news has not seen version 6. A new device has nothing to catch up on.
    const seen = Number(localStorage.getItem(NEWS_SEEN) ?? (knownDevice ? 5 : LATEST));
    const isReload = performance.getEntriesByType('navigation')[0]?.type === 'reload';
    // Opened in another way: nobody asked for news, so it waits for the next update.
    const news = isReload && !document.querySelector('dialog[open]') ? newsSince(seen) : [];
    localStorage.setItem(NEWS_SEEN, news.length ? LATEST : seen);
    if (news.length) openNews(news);
  } catch { /* storage can be off */ }
}
function openNews(news) {
  const all = news === NEWS;
  $('news-title').textContent = all ? 'Alle Versionen' : 'Was ist neu?';
  $('news-foot').hidden = all;
  $('news-list').replaceChildren(...news.map((n) => {
    const d = date(dayNumber(n.date));
    return el('section', {},
      el('h3', {}, `Version ${n.version}`, el('span', { text: `${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` })),
      el('ul', {}, ...n.items.map((text) => el('li', { text: text.replaceAll('To-do', 'To-\u2060do') }))));
  }));
  if (!$('news').open) openWindow($('news'));
  $('news-list').scrollTop = 0;
}
$('all-news').addEventListener('click', () => { openNews(NEWS); $('news').focus(); });
$('open-news').addEventListener('click', () => { $('settings').close(); openNews(NEWS); });
$('version').textContent = `Version ${LATEST}`;

let saving = 0, pending = 0;
let lastSave = Promise.resolve();
async function refreshState() {
  const before = saving;
  const state = await api('state');
  who = state.who;
  if (saving !== before || pending) return; // a change was made meanwhile
  dinners = state.dinners;
  dishes = state.dishes;
  days = state.days ?? {};
  normals = state.normals;
  todos = state.todos;
}

async function refresh(calendarsToo) {
  try {
    if (calendarsToo) {
      const before = saving;
      const { version, ...next } = await api('config');
      $('update').hidden = !version || version === VERSION;
      const sorted = (c) => JSON.stringify({ ...c, people: [...c.people].sort((a, b) => a.id - b.id) });
      if (sorted(next) !== sorted(config)) { files.clear(); only = null; config = next; }
      else if (saving === before && !pending) arrange(next.people); // else the order was changed here meanwhile
    }
    await refreshState();
    offline = false;
    selected ??= today();
    lastToday ??= today();
    show('planner');
    render();
    showNewsOnce();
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
  openWindow($('detail'));
}
// Without this, the browser highlights the button that closes the window.
function openWindow(dialog, active = dialog) {
  dialog.tabIndex = -1;
  dialog.showModal();
  active.focus();
}
// The window for who is there on a day. It also changes the people and the normal week.
const MAX_PER_DAY = 4;
let whoDay;
const isListFull = () => who.length + config.people.filter((p) => isEveryone(p.name)).length >= MAX_PEOPLE;
// The calendar settings decide about these people, so they can't be removed here.
const hasCalendar = (w) => config.people.some((p) => p.id === w.profile && p.calendar);
const isFull = () => peopleOn(whoDay).length >= MAX_PER_DAY;
function openWho(n) {
  whoDay = n;
  showWho('list');
  openWindow($('who'));
}
function showWho(view) {
  const day = long(whoDay);
  $('who-back').hidden = view === 'list';
  $('who-back').onclick = () => showWho(view === 'edit' || (view === 'person' && !changing) ? 'list' : 'edit');
  $('who-title').textContent = { list: 'Wer ist da?', edit: 'Personen bearbeiten', normal: 'Normale Woche', person: changing ? `${changing.name} ändern` : 'Neue Person' }[view];
  $('who-line').textContent = {
    list: day, edit: 'Gilt für alle Tage', normal: `Gilt ab morgen, höchstens ${MAX_PER_DAY} pro Tag`, person: changing ? 'Gilt für alle Tage' : `Ist am ${day} da`
  }[view];
  $('person').hidden = view !== 'person';
  $('normal').hidden = view !== 'normal';
  $('who-list').hidden = $('who-foot').hidden = view === 'person' || view === 'normal';
  $('edit-who').hidden = view !== 'list';
  $('open-normal').hidden = view !== 'edit';
  if (view === 'list') listWho();
  if (view === 'edit') {
    $('is-normal').hidden = $('follow-normal').hidden = true;
    $('who-list').replaceChildren(...who.map((w) => el('button', { class: 'person', colour: whoColour(w), 'aria-label': `${w.name} ändern${hasCalendar(w) ? ', mit Kalender verbunden' : ''}`, onclick: () => editPerson(w) },
      faceOf(w), el('b', { text: w.name }), ...(hasCalendar(w) ? [icon(CALENDAR)] : []), icon(PENCIL))), ...newPerson());
    if (isFull() && !isListFull()) $('who-line').textContent += `. Am ${DAYS[weekday(whoDay)]} sind schon ${MAX_PER_DAY} da`;
  }
  $('who').focus();
}
// Someone new is there on this day at once, so there has to be room for them.
function newPerson() {
  if (isListFull()) return [];
  const button = el('button', { id: 'add-person', class: 'person', onclick: () => editPerson(null) }, el('span', {}, icon(PLUS)), el('b', { text: 'Neue Person' }));
  button.disabled = isFull();
  return [button];
}
function listWho() {
  const day = dayKey(whoDay);
  const update = () => {
    const full = isFull();
    for (const w of who) $('who-' + w.id).disabled = full && !$('who-' + w.id).checked;
    if ($('add-person')) $('add-person').disabled = full;
    $('who-line').textContent = long(whoDay) + (full ? `, höchstens ${MAX_PER_DAY} pro Tag` : '');
    $('follow-normal').hidden = !days[day];
    $('is-normal').hidden = Boolean(days[day]);
  };
  $('who-list').replaceChildren(...who.map((w) => {
    const box = el('input', { type: 'checkbox', id: 'who-' + w.id });
    box.checked = thereOn(whoDay).includes(w.id);
    box.addEventListener('change', () => {
      const there = who.map((x) => x.id).filter((id) => $('who-' + id)?.checked);
      days[day] = there;
      update();
      render();
      save('day/' + day, { who: there });
    });
    return el('label', { class: 'person', colour: whoColour(w) }, faceOf(w), el('b', { text: w.name }), box, icon(CHECK));
  }), ...newPerson());
  update();
  $('follow-normal').onclick = () => {
    delete days[day];
    $('who').close();
    render();
    save('day/' + day, { who: null });
  };
}

// The settings menu: a list of name tags, with a form for one of them.
let changing = null; // the tag or person in the open form, or null for a new one
let photo;           // undefined: unchanged, '': removed, or the picture being placed
function listSettings() {
  $('settings-list').hidden = false;
  $('profile').hidden = true;
  $('profile-link').value = '';
  $('order-hint').hidden = config.people.length < 2;
  $('profiles').replaceChildren(...config.people.map((p, i) => el('div', { colour: colour(i) },
    ...(config.people.length > 1 ? [el('button', { class: 'grip', 'aria-label': `${p.name} verschieben, mit den Pfeiltasten nach oben oder unten` }, icon(GRIP))] : []),
    el('button', { class: 'tag', onclick: () => editProfile(p) },
      el('b', { text: p.name }), el('span', { text: p.calendar ? 'Kalender verbunden' : 'Ohne Kalender' })))));
}
function moveProfile(from, to) {
  if (from === to || to < 0 || to >= config.people.length) return;
  const people = [...config.people];
  people.splice(to, 0, ...people.splice(from, 1));
  arrange(people);
  listSettings();
  render();
  save('profiles/order', { ids: people.map((p) => p.id) });
}
// A finger drags a name by its grip, so that the rest of the row still scrolls. A mouse can take it anywhere.
let drag = null, dragged = false;
$('profiles').addEventListener('pointerdown', (event) => {
  dragged = false;
  const row = event.target.closest('#profiles > div');
  if (drag || !row || event.button || config.people.length < 2 || (event.pointerType !== 'mouse' && !event.target.closest('.grip'))) return;
  const rows = [...$('profiles').children], from = rows.indexOf(row);
  drag = { id: event.pointerId, row, rows, from, to: from, y: event.clientY, scrolled: $('settings').scrollTop, step: rows[1].offsetTop - rows[0].offsetTop };
});
$('profiles').addEventListener('pointermove', (event) => {
  if (event.pointerId !== drag?.id) return;
  const { row, rows, from, y, scrolled, step } = drag, window = $('settings');
  if (!dragged) {
    if (Math.abs(event.clientY - y) < 5) return;
    dragged = true;
    $('profiles').setPointerCapture(event.pointerId);
    $('profiles').classList.add('dragging');
    row.classList.add('held');
  }
  const box = window.getBoundingClientRect();
  if (event.clientY > box.bottom - 40) window.scrollTop += 10;
  if (event.clientY < box.top + 40) window.scrollTop -= 10;
  const way = Math.max(-from * step, Math.min((rows.length - 1 - from) * step, event.clientY - y + window.scrollTop - scrolled));
  const to = drag.to = from + Math.round(way / step);
  rows.forEach((r, i) => { r.style.translate = `0 ${r === row ? way : i > from && i <= to ? -step : i < from && i >= to ? step : 0}px`; });
});
for (const kind of ['pointerup', 'pointercancel']) $('profiles').addEventListener(kind, (event) => {
  if (event.pointerId !== drag?.id) return;
  const { row, rows, from, to } = drag;
  drag = null;
  $('profiles').classList.remove('dragging');
  row.classList.remove('held');
  for (const r of rows) r.style.translate = '';
  if (dragged && kind === 'pointerup') moveProfile(from, to);
});
// Letting go of a name is not a tap on it.
$('profiles').addEventListener('click', (event) => { if (dragged && event.detail) event.stopPropagation(); }, true);
$('profiles').addEventListener('keydown', (event) => {
  const by = { ArrowUp: -1, ArrowDown: 1 }[event.key], grip = event.target.closest('.grip');
  if (!by || !grip || drag) return;
  event.preventDefault();
  const from = [...$('profiles').children].indexOf(grip.parentElement);
  moveProfile(from, from + by);
  $('profiles').children[Math.max(0, Math.min(config.people.length - 1, from + by))].firstChild.focus();
});
let draft; // the normal week being changed
function openNormal() {
  draft = normals.at(-1).week.map((list) => list.filter((id) => who.some((w) => w.id === id)));
  $('normal-error').textContent = '';
  showWho('normal');
  $('normal-week').replaceChildren(...DAYS.map((day, i) => {
    const buttons = who.map((w) => el('button', {
      type: 'button', colour: whoColour(w), 'aria-label': `${w.name} am ${day}`, onclick: () => {
        draft[i] = draft[i].includes(w.id) ? draft[i].filter((id) => id !== w.id) : [...draft[i], w.id];
        update();
      }
    }, faceOf(w)));
    const update = () => who.forEach((w, k) => {
      const on = draft[i].includes(w.id);
      buttons[k].setAttribute('aria-pressed', String(on));
      buttons[k].disabled = !on && draft[i].length >= MAX_PER_DAY;
    });
    update();
    return el('div', {}, el('b', { text: day.slice(0, 2) }), ...buttons);
  }));
}
function openForm(kind, item) {
  changing = item;
  $(kind + '-name').value = item?.name ?? '';
  $(kind + '-error').textContent = '';
  const remove = $('remove-' + kind);
  remove.hidden = !item;
  remove.className = 'danger';
  remove.textContent = 'Entfernen';
}
function editProfile(p) {
  openForm('profile', p);
  $('settings-list').hidden = true;
  $('profile').hidden = false;
  $('profile-title').textContent = p ? `${p.name} ändern` : 'Neuer Name';
  $('profile-link').value = '';
  $('profile-link-label').textContent = p?.calendar ? 'Neuer geheimer Kalenderlink (leer lassen, um den jetzigen zu behalten)' : 'Geheimer Kalenderlink (kann auch leer bleiben)';
}
function editPerson(w) {
  openForm('person', w);
  const fixed = Boolean(w && hasCalendar(w));
  if (fixed) $('remove-person').hidden = true;
  $('linked').hidden = !fixed;
  $('save-person').textContent = w ? 'Speichern' : 'Hinzufügen';
  $('save-person').disabled = !w;
  photo = undefined;
  showPhoto();
  showWho('person');
  if (!w) $('person-name').focus();
}
function showPhoto() {
  const has = Boolean(photo || (photo === undefined && changing?.photo));
  $('photo-canvas').hidden = $('photo-zoom-label').hidden = !photo;
  $('photo-now').hidden = Boolean(photo);
  $('photo-now').style.setProperty('--c', changing ? whoColour(changing) : '#f1f3f6');
  $('photo-now').classList.toggle('none', !changing);
  $('photo-now').replaceChildren(changing ? faceOf({ ...changing, name: $('person-name').value, ...(photo === '' && { photo: 0 }) }) : icon(CAMERA));
  $('choose-photo').textContent = has ? 'Anderes Foto' : 'Foto';
  $('remove-photo').hidden = !has;
  if (photo) drawPhoto();
}
// Keeps the round part filled, wherever the photo is moved.
function drawPhoto() {
  const { image, zoom } = photo, size = 320;
  const scale = zoom * size / Math.min(image.width, image.height), half = size / 2 / scale;
  photo.x = Math.min(Math.max(photo.x, half), image.width - half);
  photo.y = Math.min(Math.max(photo.y, half), image.height - half);
  photo.scale = scale;
  const canvas = $('photo-canvas').getContext('2d');
  canvas.fillStyle = '#fff';
  canvas.fillRect(0, 0, size, size);
  canvas.drawImage(image, photo.x - half, photo.y - half, half * 2, half * 2, 0, 0, size, size);
}
const SETTINGS_ERRORS = {
  bad_name: 'Dieser Name geht nicht. Nimm höchstens 20 Zeichen, ohne / und @.',
  bad_link: 'Unter diesem Link wurde kein Kalender gefunden. Kopiere ihn bitte noch einmal.',
  bad_photo: 'Dieses Foto geht nicht. Nimm bitte ein anderes.',
  same_name: 'Diesen Namen gibt es schon.',
  same_link: 'Dieser Link gehört schon zu einem anderen Namen.',
  day_full: `An einem Tag sind höchstens ${MAX_PER_DAY} Personen da.`,
  has_calendar: 'Ist mit einem Kalender verbunden. Entferne ihn zuerst in den Einstellungen.',
  too_many: 'Mehr passen nicht. Entferne zuerst jemanden.',
  not_found: 'Diesen Namen gibt es nicht mehr.'
};
async function change(kind, method, body) {
  const path = kind === 'normal' ? 'normal' : (kind === 'profile' ? 'profiles' : 'who') + (changing ? '/' + changing.id : '');
  const buttons = $(kind).querySelectorAll('button');
  for (const b of buttons) b.disabled = true;
  $(kind + '-error').textContent = '';
  try {
    await lastSave; // a day changed just before counts too
    await api(path, method, body);
    await refresh(kind !== 'normal'); // a person can have a name tag
    if (kind === 'profile') listSettings();
    else showWho(changing || kind === 'normal' ? 'edit' : 'list');
  } catch (error) {
    if (gate(error)) { $('settings').close(); $('who').close(); }
    $(kind + '-error').textContent = SETTINGS_ERRORS[error.body?.error] || 'Das hat nicht geklappt. Versuche es noch einmal.';
  } finally {
    for (const b of buttons) b.disabled = false;
  }
}
function openDinner(n) {
  editing = n;
  $('dinner-day').textContent = long(n);
  $('dish-search').value = '';
  $('clear-dinner').hidden = !dinners[dayKey(n)];
  removed = null;
  $('dishes').classList.remove('deleting');
  $('dishes').style.flexBasis = $('dinner').style.marginTop = '';
  listDishes();
  // Ready for typing, but not on a touch screen, where that would bring up the keyboard.
  openWindow($('dinner'), matchMedia('(hover: hover) and (pointer: fine)').matches ? $('dish-search') : undefined);
  $('dishes').scrollTop = 0;
  // Keeps its place and height while searching and deleting, so nothing jumps.
  $('dinner').style.marginTop = $('dinner').getBoundingClientRect().top + 'px';
  listHeight = $('dishes').offsetHeight;
  $('dishes').style.flexBasis = listHeight + 'px';
}
let listHeight = 0; // of the whole list
let removed = null; // dish that was just deleted
const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const wanted = () => $('dish-search').value.trim().replace(/\s+/g, ' ');
// The dishes that match the search, those that start with it first. Enter takes the first of those, or adds a new dish.
function findDishes() {
  const text = plain(wanted()), starts = (d) => plain(d).startsWith(text);
  // The dish of this day always shows, also when it is not in the list any more.
  const current = dinners[dayKey(editing)], all = !current || dishes.includes(current) ? dishes : [...dishes, current];
  const found = all.filter((d) => plain(d).includes(text)).sort((a, b) => starts(b) - starts(a) || a.localeCompare(b, 'de'));
  const same = found.find((d) => d.toLowerCase() === wanted().toLowerCase());
  return { found, isNew: Boolean(text) && !same, enter: text ? same ?? found.find(starts) ?? wanted() : null };
}
function listDishes() {
  const { found, isNew, enter } = findDishes(), current = dinners[dayKey(editing)];
  $('dishes').replaceChildren(...found.map((d) => el('div', { class: d === enter ? 'dish enter' : 'dish' },
    el('button', { 'aria-pressed': String(d === current), onclick: () => pickDish(d) }, el('span', { text: d }), ...(d === current ? [icon(CHECK)] : [])),
    ...(dishes.includes(d) ? [el('button', { class: 'delete', 'aria-label': `${d} aus der Liste löschen`, title: 'Aus der Liste löschen', onclick: () => deleteDish(d) }, icon(CROSS))] : []))),
  ...(isNew ? [el('button', { class: enter === wanted() ? 'new-dish enter' : 'new-dish', text: `+ „${wanted()}“ hinzufügen`, onclick: () => setDinner(wanted()) })] : []));
  $('dish-status').textContent = removed ? `„${removed}“ gelöscht` : '';
  $('undo-dish').hidden = !removed;
  if (!$('dinner').open) return;
  // The row for a new dish can need more room than the whole list had.
  $('dishes').style.flexBasis = 0;
  $('dishes').style.flexBasis = Math.max(listHeight, $('dishes').scrollHeight) + 'px';
}
function deleteDish(name) {
  dishes = dishes.filter((d) => d !== name);
  removed = name;
  listDishes();
  save('dish', { name, listed: false });
}
let heldDish = false; // the finger that started deleting is still down
function pickDish(name) {
  if (heldDish) return;
  if ($('dishes').classList.contains('deleting')) $('dishes').classList.remove('deleting');
  else setDinner(name);
}
function setDinner(name) {
  const day = dayKey(editing);
  if (name) dinners[day] = name; else delete dinners[day];
  if (name && !dishes.some((d) => d.toLowerCase() === name.toLowerCase())) dishes.push(name);
  $('dinner').close();
  render();
  save('dinner/' + day, { name });
}

// The to-dos that the family shares. Only a deadline gives one a colour: soon or passed.
let removedTodo = null; // just deleted, and can still come back
const justDone = new Set(); // these stay in their place for a moment, in case the tap was a mistake
let folding = 0, takenBack = null, cheer = null; // cheer: the last open one was just done
let drawnRows = new Map(); // rows stay as they are until something in them changes, so that nothing interrupts an animation
const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let doneShown = 0; // how many of the done ones are in view
function changeTodo(todo, change) {
  // The server does the same.
  const more = { ...('done' in change && { doneAt: change.done && Date.now() }), ...(('due' in change || 'someday' in change) && { place: null }) };
  todos = todos.map((t) => (t.id === todo.id ? { ...t, ...change, ...more } : t));
  render();
  save('todo/' + todo.id, change);
}
function tickTodo(todo, tick) {
  const isDone = !todo.done, isLast = isDone && !todos.some((t) => !t.done && t.id !== todo.id);
  const { left, top, width, height } = tick.getBoundingClientRect();
  if (isDone) justDone.add(todo.id); else justDone.delete(todo.id);
  takenBack = isDone ? null : todo.id;
  if (isLast) cheer = Object.assign(el('p', { class: 'cheer', role: 'status' }, el('span', {}, icon(CHECK)), 'Alles erledigt!'), { day: today() });
  changeTodo(todo, { done: isDone ? dayKey(today()) : null });
  takenBack = null;
  // Each tick starts the wait again, so the list stays put while someone is still ticking.
  clearTimeout(folding);
  folding = setTimeout(foldDone, 2500);
  if (!isDone || isStill()) return;
  if (isLast) {
    const box = document.querySelector('.todos').getBoundingClientRect(), low = Math.min(box.bottom, innerHeight - $('tabs').offsetHeight);
    confetti({ left: box.left, right: box.right, bottom: low, height: low - Math.max(0, box.top) });
  } else if (todo.due && dayNumber(todo.due) >= today()) burst(left + width / 2, top + height / 2);
}
// What was just done folds away, and the rest of the list slides up.
function foldDone() {
  if (carried) { folding = setTimeout(foldDone, 500); return; }
  const ids = [...justDone], rows = openRows().filter((r) => ids.includes(r.dataset.id));
  if (!rows.length || isStill()) return dropDone(ids);
  for (const row of rows) {
    row.classList.add('folding');
    row.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 80, fill: 'forwards' });
    row.animate([{ height: `${row.offsetHeight}px` }, { height: '0px' }], { duration: 170, delay: 45, easing: 'cubic-bezier(.3, 0, .1, 1)', fill: 'forwards' });
  }
  setTimeout(() => dropDone(ids), 215);
}
function dropDone(ids) {
  for (const id of ids) justDone.delete(id);
  listTodos();
}
function addTodo(todo) {
  todos = [...todos, todo];
  render();
  const { id, doneAt, place, ...fields } = todo;
  save('todo/' + id, { ...fields, isNew: true });
}
function removeTodo(todo) {
  clearTimeout(removedTodo?.timer);
  removedTodo = { todo, nth: todos.findIndex((t) => t.id === todo.id), timer: setTimeout(() => { removedTodo = null; listTodos(); }, 8000) };
  todos = todos.filter((t) => t.id !== todo.id);
  render();
  save('todo/' + todo.id, { gone: true });
}
// The deleted one is still shown in its place.
const withRemoved = () => (removedTodo ? todos.filter((t) => t.id !== removedTodo.todo.id).toSpliced(removedTodo.nth, 0, { ...removedTodo.todo, gone: true }) : todos);
const openIds = (list) => arrangeTodos(list, today(), justDone).open.map((t) => t.todo.id);
function undoRemoveTodo() {
  const { todo, timer } = removedTodo, order = openIds(withRemoved());
  clearTimeout(timer);
  removedTodo = null;
  addTodo(todo);
  if (!todo.done && (todo.place != null || openIds(todos).join() !== order.join())) orderTodos(order);
}
function orderTodos(ids) {
  todos = todos.map((t) => (ids.includes(t.id) ? { ...t, place: ids.indexOf(t.id) } : t));
  render();
  save('todos/order', { ids });
}
function listTodos() {
  if (carried?.lifted) return; // drawn when it is put down
  stopCarrying();
  const now = today();
  const { open, done } = arrangeTodos(withRemoved(), now, justDone);
  const overdue = open.filter((t) => t.late && !t.todo.done && !t.todo.gone).length;
  $('late-count').hidden = !overdue;
  $('late-count').textContent = overdue;
  $('todos-tab').setAttribute('aria-label', overdue ? `To-dos, ${overdue} überfällig` : 'To-dos');
  if (cheer && (cheer.day !== now || open.some((t) => !t.todo.done && !t.todo.gone))) cheer = null;
  const rows = new Map();
  const row = (t, isOpen) => {
    const key = JSON.stringify([t.todo.id, { ...t.todo, doneAt: null }, t.near, t.late, isOpen, open.length > 1, now]);
    rows.set(key, drawnRows.get(key) ?? newRow(t, isOpen));
    return rows.get(key);
  };
  const newRow = ({ todo, near, late }, isOpen) => {
    if (todo.gone) {
      return el('div', { class: 'todo gone' }, el('p', { text: `„${todo.text}“ gelöscht` }), el('button', { class: 'plain', text: 'Rückgängig', onclick: undoRemoveTodo }));
    }
    const isJustDone = todo.done && isOpen;
    return el('div', { class: ['todo', todo.done ? 'done' : late ? 'late' : near && 'near', isJustDone && 'just-done', isJustDone && todo.due && !late && 'in-time', todo.id === takenBack && 'taken-back'].filter(Boolean).join(' '), ...(isOpen && { 'data-id': todo.id }) },
      el('button', { class: 'tick', role: 'checkbox', 'aria-checked': String(Boolean(todo.done)), 'aria-label': `${todo.text} erledigt`, onclick: (event) => tickTodo(todo, event.currentTarget.firstChild) },
        el('span', {}, ...(todo.done ? [icon(CHECK)] : []))),
      el('div', { class: 'what' },
        el('button', { class: 'text', onclick: () => openTodo(todo) }, el('span', { text: todo.text })),
        todo.done ? el('span', { text: doneText(todo.done, now) })
          : el('button', { class: todo.due ? 'when' : 'when none', text: todo.due ? dueText(todo.due, now) : 'Bis wann?', 'aria-label': `${todo.text}: ${todo.due ? dueText(todo.due, now) + ', Datum ändern' : 'Bis wann?'}`, onclick: () => openDue(todo) })),
      ...(isOpen && open.length > 1 && !todo.done ? [el('button', { class: 'grip', 'aria-label': `${todo.text} verschieben, mit den Pfeiltasten nach oben oder unten` }, icon(GRIP))] : []));
  };
  const { classList, parentElement } = document.activeElement, focused = parentElement?.closest('#todos [data-id]')?.dataset.id;
  const list = [...open.map((t) => row(t, true)), ...(cheer ? [cheer] : open.length ? [] : [el('p', { text: 'Nichts zu tun' })]),
    ...(done.length ? doneShown ? [
      el('div', { class: 'done-head' }, el('h2', { text: 'Erledigt' }), el('button', { class: 'plain', text: 'Ausblenden', onclick: () => showDone(0) })),
      ...done.slice(0, doneShown).map((t) => row(t)),
      ...(done.length > doneShown ? [el('button', { class: 'plain', text: `Alle ${done.length} anzeigen`, onclick: () => showDone(Infinity) })] : [])
    ] : [el('button', { class: 'plain', text: `Letzte ${done.length > 1 ? Math.min(done.length, FEW_DONE) + ' ' : ''}erledigte anzeigen`, onclick: () => showDone(FEW_DONE) })] : [])];
  drawnRows = rows;
  for (const old of [...$('todos').children]) if (!list.includes(old)) old.remove();
  list.forEach((node, i) => { if ($('todos').children[i] !== node) $('todos').insertBefore(node, $('todos').children[i] ?? null); });
  // A row can be drawn anew, so the keyboard goes back to where it was.
  if (focused) $('todos').querySelector(`[data-id="${focused}"] .${classList[0]}`)?.focus({ preventScroll: true });
}
const FEW_DONE = 5;
function showDone(count) {
  const opens = !doneShown && count;
  doneShown = count;
  listTodos();
  if (opens) $('todos').lastChild.scrollIntoView({ block: 'nearest' });
}

// A to-do can be dragged to another place among the open ones. A finger takes it by its grip, or holds it for a moment first, so that the list still scrolls.
let carried = null, wasHeld = false;
const openRows = () => [...$('todos').querySelectorAll('[data-id]')];
function stopCarrying() {
  clearTimeout(carried?.timer);
  cancelAnimationFrame(carried?.frame);
  carried = null;
}
function liftTodo() {
  const scroller = getComputedStyle($('todos')).overflowY === 'auto' ? $('todos') : document.scrollingElement;
  const spots = carried.rows.map((r) => ({ top: r.offsetTop, height: r.offsetHeight, bottom: r.offsetTop + r.offsetHeight }));
  clearTimeout(carried.timer);
  Object.assign(carried, { lifted: true, scroller, scrolled: scroller.scrollTop, spots });
  wasHeld = true;
  $('todos').setPointerCapture(carried.id);
  $('todos').classList.add('dragging');
  carried.row.classList.add('held');
  followTodo();
}
function followTodo() {
  const { row, rows, from, spots, scroller, scrolled, startY, y } = carried, own = spots[from];
  const least = spots[0].top - own.top, most = spots.at(-1).bottom - own.bottom;
  const wanted = y - startY + scroller.scrollTop - scrolled, way = Math.max(least, Math.min(most, wanted));
  // Near the edge, the list moves along, as far as the open ones go.
  const box = scroller === $('todos') ? scroller.getBoundingClientRect() : { top: 0, bottom: innerHeight - $('tabs').offsetHeight };
  if (y > box.bottom - 50 && wanted < most) scroller.scrollTop += 6;
  if (y < box.top + 50 && wanted > least) scroller.scrollTop -= 6;
  const passed = spots.map(({ top, height }, i) => (i > from ? own.bottom + way > top + height / 2 : i < from && own.top + way < top + height / 2));
  carried.to = from + passed.reduce((sum, is, i) => sum + (is ? Math.sign(i - from) : 0), 0);
  rows.forEach((r, i) => { r.style.translate = `0 ${r === row ? way : passed[i] ? Math.sign(from - i) * own.height : 0}px`; });
  carried.frame = requestAnimationFrame(followTodo);
}
function moveTodo(rows, from, to) {
  const ids = rows.map((r) => r.dataset.id);
  ids.splice(to, 0, ...ids.splice(from, 1));
  orderTodos(ids);
}
$('todos').addEventListener('pointerdown', (event) => {
  if (carried) return;
  wasHeld = false;
  const row = event.target.closest('[data-id]:not(.done)'), rows = openRows();
  if (!row || event.button || rows.length < 2) return;
  const isMouse = event.pointerType === 'mouse', atOnce = isMouse || event.target.closest('.grip'), { pointerId: id, clientX: x, clientY: y } = event;
  carried = { id, isMouse, atOnce, row, rows, from: rows.indexOf(row), to: rows.indexOf(row), x, y, startY: y, timer: atOnce ? 0 : setTimeout(liftTodo, 350) };
});
$('todos').addEventListener('pointermove', (event) => {
  if (event.pointerId !== carried?.id) return;
  if (carried.lifted) { carried.y = event.clientY; return; }
  const moved = Math.hypot(event.clientX - carried.x, event.clientY - carried.startY);
  if (carried.atOnce && moved >= 5) { carried.y = event.clientY; liftTodo(); }
  else if (!carried.atOnce && moved > 8) stopCarrying(); // the finger scrolls
});
for (const kind of ['pointerup', 'pointercancel']) $('todos').addEventListener(kind, (event) => {
  if (event.pointerId !== carried?.id) return;
  const { lifted, rows, from, to } = carried;
  stopCarrying();
  if (!lifted) return;
  $('todos').classList.remove('dragging');
  for (const row of rows) { row.classList.remove('held'); row.style.translate = ''; }
  if (kind === 'pointerup' && from !== to) moveTodo(rows, from, to);
  else listTodos();
});
// The list must not scroll under a to-do that is carried, and holding one opens no menu.
$('todos').addEventListener('touchmove', (event) => { if (carried?.lifted) event.preventDefault(); }, { passive: false });
$('todos').addEventListener('contextmenu', (event) => { if (carried && !carried.isMouse) event.preventDefault(); });
// Letting go of a to-do is not a tap on it.
$('todos').addEventListener('click', (event) => { if (wasHeld && event.detail) event.stopPropagation(); }, true);
$('todos').addEventListener('keydown', (event) => {
  const by = { ArrowUp: -1, ArrowDown: 1 }[event.key], row = event.target.closest('.grip')?.parentElement;
  if (!by || !row || carried) return;
  event.preventDefault();
  const rows = openRows(), from = rows.indexOf(row);
  if (!rows[from + by]) return;
  moveTodo(rows, from, from + by);
});

// A new to-do is only a line of text. The line stays open for the next one, and the deadline can be added in the list.
const cleanText = (field) => $(field).value.trim().replace(/\s+/g, ' ');
let closing;
function startTodo() {
  clearTimeout(closing);
  $('new-todo').hidden = false;
  $('new-text').focus();
  showTop();
}
function showTop() {
  $('todos').scrollTop = 0;
  if (tab === 'todos') scrollTo(0, 0);
}
function saveNewTodo() {
  const text = cleanText('new-text');
  $('new-text').value = '';
  if (!text) return;
  addTodo({ id: crypto.randomUUID(), text, since: dayKey(today()), due: null, someday: false, done: null });
  showTop();
}
function closeNewTodo() {
  clearTimeout(closing);
  $('new-todo').hidden = true;
  $('new-text').value = '';
}

let openedTodo = null;
function openTodo(todo) {
  openedTodo = todo;
  $('todo-line').textContent = `Auf der Liste ${ageText(today() - dayNumber(todo.since))}`;
  $('todo-text').value = todo.text;
  openWindow($('todo'));
}
function saveTodo() {
  const text = cleanText('todo-text');
  if (!text) return;
  $('todo').close();
  if (text !== openedTodo.text) changeTodo(openedTodo, { text });
}
function openDue(todo) {
  openedTodo = todo;
  const ends = weekEnds(today()), now = todo.due ? ['this', 'next'][ends.indexOf(todo.due)] ?? 'date' : '';
  $('due-line').textContent = todo.text;
  $('this-week').textContent = `bis ${dateText(ends[0])}`;
  $('next-week-end').textContent = `bis ${dateText(ends[1])}`;
  for (const choice of $('due-choices').children) {
    choice.setAttribute('aria-pressed', String(choice.dataset.due === now));
    choice.hidden = choice.dataset.due === 'none' && !todo.due;
  }
  $('due-date').value = now === 'date' ? todo.due : '';
  $('due-form').hidden = now !== 'date';
  openWindow($('due'));
}
function saveDue(due) {
  $('due').close();
  if (due !== openedTodo.due) changeTodo(openedTodo, { due, someday: false });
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
$('open-settings').addEventListener('click', () => { listSettings(); openWindow($('settings')); });
$('add-profile').addEventListener('click', () => editProfile(null));
$('linked').prepend(icon(CALENDAR));
$('open-normal').addEventListener('click', openNormal);
$('normal').addEventListener('submit', (event) => { event.preventDefault(); change('normal', 'PUT', { week: draft }); });
$('edit-who').addEventListener('click', () => showWho('edit'));
$('profile').addEventListener('submit', (event) => {
  event.preventDefault();
  change('profile', changing ? 'PUT' : 'POST', { name: $('profile-name').value, url: $('profile-link').value });
});
$('person').addEventListener('submit', (event) => {
  event.preventDefault();
  change('person', changing ? 'PUT' : 'POST', {
    name: $('person-name').value, photo: photo ? $('photo-canvas').toDataURL('image/jpeg', .85).split(',')[1] : photo,
    ...(!changing && { day: dayKey(whoDay) })
  });
});
$('cancel-profile').addEventListener('click', listSettings);
for (const kind of ['profile', 'person']) {
  $('remove-' + kind).addEventListener('click', () => {
    const button = $('remove-' + kind);
    if (button.className === 'danger sure') change(kind, 'DELETE');
    else { button.className = 'danger sure'; button.textContent = 'Wirklich entfernen?'; }
  });
}
$('person-name').addEventListener('input', () => {
  $('save-person').disabled = !$('person-name').value.trim();
  if (!photo) showPhoto();
});
for (const id of ['choose-photo', 'photo-now']) $(id).addEventListener('click', () => $('photo-file').click());
$('photo-file').addEventListener('change', async () => {
  const [file] = $('photo-file').files, open = changing;
  $('photo-file').value = '';
  if (!file) return;
  $('person-error').textContent = '';
  try {
    const image = await createImageBitmap(file);
    if ($('person').hidden || changing !== open) return; // closed meanwhile
    // Faces are mostly in the upper part of an upright photo.
    photo = { image, zoom: 1, x: image.width / 2, y: image.height * .4 };
    $('photo-zoom').value = 1;
    showPhoto();
  } catch { $('person-error').textContent = SETTINGS_ERRORS.bad_photo; }
});
$('remove-photo').addEventListener('click', () => { photo = photo && changing?.photo ? undefined : ''; showPhoto(); });
$('photo-zoom').addEventListener('input', () => { photo.zoom = Number($('photo-zoom').value); drawPhoto(); });
let held = null; // where the finger last was
$('photo-canvas').addEventListener('pointerdown', (event) => {
  $('photo-canvas').setPointerCapture(event.pointerId);
  held = [event.clientX, event.clientY];
});
$('photo-canvas').addEventListener('lostpointercapture', () => { held = null; });
$('photo-canvas').addEventListener('pointermove', (event) => {
  if (!held || !photo) return;
  const perPixel = 320 / $('photo-canvas').clientWidth / photo.scale;
  photo.x -= (event.clientX - held[0]) * perPixel;
  photo.y -= (event.clientY - held[1]) * perPixel;
  held = [event.clientX, event.clientY];
  drawPhoto();
});
for (const button of document.querySelectorAll('.round')) button.append(icon(button.id === 'who-back' ? BACK : CROSS));
$('dish-search').addEventListener('input', () => { $('dishes').scrollTop = 0; listDishes(); });
$('find').addEventListener('submit', (event) => {
  event.preventDefault();
  const { enter } = findDishes();
  if (enter) setDinner(enter);
});
$('undo-dish').addEventListener('click', () => {
  const name = removed;
  dishes.push(name);
  removed = null;
  listDishes();
  save('dish', { name, listed: true });
});
// A finger can't hover, so holding a dish shows the crosses.
let hold = null;
$('dishes').addEventListener('pointerdown', (event) => {
  heldDish = false;
  if (event.pointerType === 'mouse' || !event.target.closest('.dish')) return;
  const { clientX: x, clientY: y } = event;
  hold = { x, y, timer: setTimeout(() => { heldDish = true; $('dishes').classList.add('deleting'); }, 500) };
});
const letGo = () => clearTimeout(hold?.timer);
$('dishes').addEventListener('pointermove', (event) => { if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) letGo(); });
for (const kind of ['pointerup', 'pointercancel']) $('dishes').addEventListener(kind, letGo);
$('dishes').addEventListener('contextmenu', (event) => { if (heldDish) event.preventDefault(); });
// Keeps the window above the keyboard of a phone.
const aboveKeyboard = () => {
  const { height, offsetTop } = window.visualViewport;
  for (const id of ['dinner', 'who', 'todo', 'new-todo']) {
    $(id).style.setProperty('--visible', height + 'px');
    $(id).style.setProperty('--keyboard', Math.max(0, innerHeight - height - offsetTop) + 'px');
  }
};
for (const kind of ['resize', 'scroll']) window.visualViewport?.addEventListener(kind, aboveKeyboard);
$('clear-dinner').addEventListener('click', () => setDinner(''));
// On a phone the week and the to-dos each have a tab. Larger screens show both, and no tabs.
const scrolled = {};
let tab = 'week', leftAt = 0;
function showTab(next) {
  // A tap on the tab that is open goes back to the top.
  scrolled[tab] = next === tab ? 0 : scrollY;
  tab = next;
  $('planner').classList.toggle('on-todos', tab === 'todos');
  for (const name of ['week', 'todos']) $(name + '-tab').setAttribute('aria-current', name === tab ? 'page' : 'false');
  scrollTo(0, scrolled[tab] ?? 0);
}
showTab(tab);
$('week-tab').addEventListener('click', () => showTab('week'));
$('todos-tab').addEventListener('click', () => showTab('todos'));
// A phone keeps the page when the planner is closed, so opening it again later starts with the week too.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) leftAt = Date.now();
  else if (tab !== 'week' && Date.now() - leftAt > 10 * 60_000 && !document.querySelector('dialog[open]')) showTab('week');
});
$('add-todo').addEventListener('click', startTodo);
$('remove-todo').addEventListener('click', () => { $('todo').close(); removeTodo(openedTodo); });
$('new-todo').addEventListener('submit', (event) => { event.preventDefault(); saveNewTodo(); });
// The button must not take the focus, or the keyboard of a phone would close.
$('new-todo').addEventListener('pointerdown', (event) => { if (event.target.closest('button')) event.preventDefault(); });
$('new-todo').addEventListener('mousedown', (event) => { if (event.target.closest('button')) event.preventDefault(); });
$('new-text').addEventListener('keydown', (event) => { if (event.key === 'Escape') closeNewTodo(); });
$('new-text').addEventListener('blur', () => {
  // Another app or window is in front for a moment.
  if (document.activeElement === $('new-text')) return;
  // What was typed is kept. Waits a moment, so that the tap that ended the typing still finds what it was on.
  closing = setTimeout(() => { if ($('new-todo').hidden) return; saveNewTodo(); closeNewTodo(); }, 250);
});
$('due-choices').addEventListener('click', (event) => {
  const choice = event.target.closest('button')?.dataset.due, [thisWeek, nextWeek] = weekEnds(today());
  if (!choice) return;
  if (choice !== 'date') return saveDue({ this: thisWeek, next: nextWeek, none: null }[choice]);
  for (const other of $('due-choices').children) other.setAttribute('aria-pressed', String(other.dataset.due === 'date'));
  $('due-form').hidden = false;
  $('due-date').focus();
  try { $('due-date').showPicker(); } catch { /* an older browser, a tap on the field opens it */ }
});
$('due-form').addEventListener('submit', (event) => { event.preventDefault(); saveDue($('due-date').value); });
$('todo-form').addEventListener('submit', (event) => { event.preventDefault(); saveTodo(); });
const weekAt = (by) => selected + 7 * by;
const monthAt = (by) => firstOf(date(selected).getUTCFullYear(), monthOf(selected) + by);
$('prev-week').addEventListener('click', () => go(weekAt(-1)));
$('next-week').addEventListener('click', () => go(weekAt(1)));
$('current-week').addEventListener('click', () => go(today()));
$('prev-month').addEventListener('click', () => go(monthAt(-1)));
$('next-month').addEventListener('click', () => go(monthAt(1)));

// Swiping with a finger: the week or month moves along, with the next or previous one beside it.
// The style sheet leaves only up and down scrolling to the browser here, which then cancels the pointer.
// Zoomed in, a finger moves the page instead.
const isZoomed = () => window.visualViewport?.scale > 1.01;
window.visualViewport?.addEventListener('resize', () => document.documentElement.classList.toggle('zoomed', isZoomed()));
const EDGE = 24; // a swipe from the edge of the screen belongs to the browser
function swipeable(shown, area, fill, at) {
  const pager = shown.parentElement;
  let finger = null, beside = null, by = 0, settle = null, swiped = false;
  const move = (x) => pager.style.setProperty('--x', x + 'px');
  const step = () => shown.offsetWidth + parseFloat(getComputedStyle(pager).columnGap);
  const clear = () => {
    beside?.remove();
    beside = null;
    by = 0;
    pager.classList.remove('swiping');
    move(0);
  };
  function showBeside(next) {
    if (by === next) return;
    beside?.remove();
    by = next;
    beside = el('div', { class: shown.className, inert: '', 'aria-hidden': 'true' });
    fill(beside, at(by));
    beside.style.setProperty('--side', by);
    // The same height, unless a month has more or fewer weeks.
    if (beside.childElementCount === shown.childElementCount) beside.style.height = shown.offsetHeight + 'px';
    pager.append(beside);
  }
  function letGo(event) {
    if (!finger || event.pointerId !== finger.id) return;
    const { x, swiping, speed, last } = finger;
    finger = null;
    if (!swiping) return;
    const dx = event.type === 'pointerup' ? event.clientX - x : 0;
    const fast = event.timeStamp - last.at < 80 && Math.abs(speed) > .35 ? -Math.sign(speed) : 0; // px per ms
    const turn = event.type === 'pointerup' && (fast ? fast === by : Math.abs(dx) > step() / 3);
    const moving = [shown, beside].map((node) => node.animate({ translate: [getComputedStyle(pager).getPropertyValue('--x'), (turn ? -by * step() : 0) + 'px'] },
      { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260, easing: 'cubic-bezier(.2, .7, .3, 1)', fill: 'forwards' }));
    settle = () => {
      settle = null;
      const target = at(by);
      for (const m of moving) m.cancel();
      clear();
      if (turn) go(target);
    };
    const mine = settle;
    moving[0].onfinish = () => { if (settle === mine) settle(); };
  }
  area.addEventListener('pointerdown', (event) => {
    settle?.(); // the next swipe can start before the last one has come to rest
    swiped = false;
    if (event.pointerType === 'mouse' || isZoomed()) return;
    if (!event.isPrimary) { // a second finger
      if (finger) letGo({ type: 'pointercancel', pointerId: finger.id });
      return;
    }
    const { clientX: x, clientY: y, timeStamp } = event;
    finger = x < EDGE || x > innerWidth - EDGE ? null : { id: event.pointerId, x, y, swiping: false, speed: 0, last: { x, at: timeStamp } };
  });
  area.addEventListener('pointermove', (event) => {
    if (!finger || event.pointerId !== finger.id) return;
    const dx = event.clientX - finger.x, dy = event.clientY - finger.y;
    if (!finger.swiping) {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.3) { finger = null; return; }
      finger.swiping = swiped = true;
      area.setPointerCapture(event.pointerId); // also when the day under the finger is drawn again
      pager.classList.add('swiping');
    }
    const time = event.timeStamp - finger.last.at;
    if (time > 0) {
      finger.speed = .5 * finger.speed + .5 * (event.clientX - finger.last.x) / time;
      finger.last = { x: event.clientX, at: event.timeStamp };
    }
    showBeside(dx < 0 ? 1 : -1);
    move(Math.max(-step(), Math.min(step(), dx)));
  });
  for (const kind of ['pointerup', 'pointercancel']) area.addEventListener(kind, letGo);
  // Otherwise the browser sees a flick of its own too, and ignores a tap that comes soon after it.
  area.addEventListener('touchmove', (event) => { if (finger?.swiping && event.cancelable) event.preventDefault(); }, { passive: false });
  // The end of a swipe is not a tap on the day where it started.
  area.addEventListener('click', (event) => {
    if (!swiped || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
}
swipeable($('week'), $('week').parentElement, fillWeek, weekAt);
swipeable($('month'), $('month').closest('.card'), fillMonth, monthAt);
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (event) => {
    if ((event.target === dialog && !dialog.querySelector('form:not([hidden], #find)')) || event.target.closest('[data-close]')) dialog.close();
  });
}

// Keeps the screen on while the planner is in view. The device can refuse or end this, for example
// to save power or until the first tap, so it is asked again every minute and on every tap.
let awake = null, asking = false;
async function stayAwake() {
  if (!navigator.wakeLock || asking || document.hidden || (awake && !awake.released)) return;
  asking = true;
  try { awake = await navigator.wakeLock.request('screen'); } catch { /* asked again later */ }
  asking = false;
}
stayAwake();
setInterval(stayAwake, 60_000);
document.addEventListener('click', stayAwake);

// Full screen hides the browser's bars. iPhones don't offer it to web pages, and a planner opened from
// the Home Screen has no bars, so there is no button there. Older iPads only know the webkit names.
const root = document.documentElement;
const enterFullscreen = root.requestFullscreen ?? root.webkitRequestFullscreen;
const isFullscreen = () => Boolean(document.fullscreenElement ?? document.webkitFullscreenElement);
const leaveFullscreen = () => (document.exitFullscreen ?? document.webkitExitFullscreen).call(document);
$('fullscreen').hidden = !enterFullscreen || navigator.standalone === true || matchMedia('(display-mode: fullscreen)').matches;
$('fullscreen').addEventListener('click', async () => {
  try { await (isFullscreen() ? leaveFullscreen() : enterFullscreen.call(root)); } catch { /* the browser said no */ }
});
for (const kind of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(kind, () => {
  $('fullscreen').classList.toggle('on', isFullscreen());
  $('fullscreen').setAttribute('aria-label', isFullscreen() ? 'Vollbild beenden' : 'Vollbild');
});
// An iPad warns about typing in full screen and can block it, so writing ends full screen there.
// Only iPads and iPhones have navigator.standalone.
document.addEventListener('focusin', (event) => {
  if ('standalone' in navigator && isFullscreen() && event.target.matches('textarea, input:not([type=checkbox], [type=range], [type=file])')) leaveFullscreen();
});

let knownDevice = false;
try {
  const seen = JSON.parse(localStorage.getItem(CACHE));
  if (seen) {
    knownDevice = true;
    ({ config, events, dinners, dishes = [], days = {}, who = who, normals = normals, refreshed = null, todos = [] } = seen);
    selected = lastToday = today();
    show('planner');
    render();
    showRefreshed();
  }
} catch { /* start empty */ }
await refresh(true);

const refreshIfShown = () => { if (!document.hidden && !$('planner').hidden) refresh(true); };
setInterval(refreshIfShown, 60_000);
addEventListener('online', refreshIfShown);
setInterval(() => {
  if (selected === null || today() === lastToday) return;
  const followed = selected === lastToday; // a screen left on today follows the date
  lastToday = today();
  go(followed ? lastToday : selected);
  showRefreshed();
}, 20_000);
document.addEventListener('visibilitychange', () => { refreshIfShown(); stayAwake(); });
