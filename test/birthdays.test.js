import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import ICAL from 'ical.js';
import { birthday, expandCalendar } from '../public/calendar.js';
import { isBirthdays, isEveryone } from '../public/who.js';

const code = readFileSync(new URL('../google/birthdays.gs', import.meta.url), 'utf8');
const person = (id, name, ...dates) => ({ resourceName: 'people/' + id, names: [{ displayName: name }], birthdays: dates.map((date) => ({ date })) });

// Stands in for the parts of Google that the script uses.
function google(contacts) {
  const g = { contacts, calendars: new Map(), list: {}, triggers: [], props: {}, log: [], writes: 0 };
  const gone = () => { throw Object.assign(new Error('Not Found'), { details: { code: 404 } }); };
  const events = (id) => g.calendars.get(id) ?? gone();
  const copy = (x) => JSON.parse(JSON.stringify(x));
  let next = 1;
  createContext(Object.assign(g, { scope: {
    console: { log: (text) => g.log.push(text) },
    People: { People: { Connections: { list: (_, { pageToken }) => { // two pages
      const at = pageToken ? 2 : 0;
      return { connections: g.contacts.slice(at, pageToken ? undefined : 2), nextPageToken: !pageToken && g.contacts.length > 2 ? 'more' : undefined };
    } } } },
    Calendar: {
      Calendars: {
        get: (id) => events(id) && { id },
        insert: () => { g.writes++; const id = 'cal' + next++; g.calendars.set(id, new Map()); return { id }; },
        remove: (id) => { g.writes++; g.calendars.delete(id); }
      },
      CalendarList: { patch: (body, id) => { g.writes++; g.list[id] = copy(body); } },
      Events: {
        list: (id) => ({ items: [...events(id).values()] }),
        insert: (body, id) => { g.writes++; const event = { ...copy(body), id: 'e' + next++ }; events(id).set(event.id, event); },
        patch: (body, id, event) => { g.writes++; Object.assign(events(id).get(event), copy(body)); },
        remove: (id, event) => { g.writes++; events(id).delete(event); }
      }
    },
    ScriptApp: {
      getProjectTriggers: () => [...g.triggers], deleteTrigger: (t) => g.triggers.splice(g.triggers.indexOf(t), 1),
      newTrigger: (name) => { const t = { timeBased: () => t, everyDays: () => t, atHour: () => t, create: () => g.triggers.push(name) }; return t; }
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => g.props[k] ?? null, setProperty: (k, v) => { g.props[k] = v; }, deleteProperty: (k) => { delete g.props[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Session: { getScriptTimeZone: () => 'Europe/Amsterdam' }, Utilities: { sleep() {} }
  } }).scope);
  runInContext(code, g.scope);
  g.run = (name) => g.scope[name]();
  g.copies = () => [...g.calendars.values()].flatMap((c) => [...c.values()]);
  return g;
}
const family = () => [
  person(1, 'Alex Test', { month: 5, day: 3 }, { year: 1987, month: 5, day: 3 }), person(2, 'Kim Test', { month: 1, day: 2 }),
  person(3, 'Leap Test', { year: 2000, month: 2, day: 29 }), person(4, 'No Birthday'), person(5, 'Only a year', { year: 1990 })
];

test('the trial run lists birthdays and changes nothing', () => {
  const g = google(family());
  g.run('trialRun');
  assert.equal(g.writes, 0);
  assert.deepEqual(g.triggers, []);
  assert.match(g.log[0], /Found 3 birthdays:\n02\.01\. {6}Kim Test\n29\.02\.2000  Leap Test\n03\.05\.1987  Alex Test$/);
});
test('makes one hidden calendar, and copies each birthday once, however often it runs', () => {
  const g = google(family());
  g.run('setUp');
  const { writes } = g;
  g.run('copyBirthdays');
  assert.equal(g.writes, writes);
  g.run('setUp');
  assert.equal(g.calendars.size, 1);
  assert.equal(g.copies().length, 3);
  assert.deepEqual(g.triggers, ['copyBirthdays']);
  assert.deepEqual(Object.values(g.list), [{ hidden: true, selected: false }]);
});
test('follows new, changed and deleted contacts, but not an empty answer', () => {
  const g = google(family());
  g.run('setUp');
  g.contacts = [person(1, 'Alex New', { year: 1987, month: 5, day: 4 }), person(6, 'Baby Test', { year: 2026, month: 6, day: 1 })];
  g.run('copyBirthdays');
  assert.deepEqual(g.copies().map((e) => `${e.summary} ${e.start.date} ${e.end.date}`).sort(), ['Alex New 2026-05-04 2026-05-05', 'Baby Test 2026-06-01 2026-06-02']);
  g.contacts = [];
  assert.throws(() => g.run('copyBirthdays'), /no birthdays/);
  assert.equal(g.copies().length, 2);
});
test('stops when the calendar was deleted by hand, and undo removes everything', () => {
  const g = google(family());
  g.run('setUp');
  g.calendars.clear();
  g.run('copyBirthdays');
  assert.deepEqual([g.calendars.size, g.triggers], [0, []]);
  g.run('setUp');
  g.run('undo');
  assert.deepEqual([g.calendars.size, g.triggers, g.props], [0, [], {}]);
});
test('asks for no more than reading contacts and its own calendar', () => {
  const { oauthScopes } = JSON.parse(readFileSync(new URL('../google/appsscript.json', import.meta.url), 'utf8'));
  assert.deepEqual(oauthScopes.map((s) => s.split('/').at(-1)), ['contacts.readonly', 'calendar.app.created', 'script.scriptapp']);
});
test('the planner shows the copies with the age', () => {
  const g = google(family());
  g.run('setUp');
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', ...g.copies().flatMap((e) => ['BEGIN:VEVENT', 'UID:' + e.id, 'DTSTART;VALUE=DATE:' + e.start.date.replaceAll('-', ''),
    'DTEND;VALUE=DATE:' + e.end.date.replaceAll('-', ''), ...e.recurrence, 'SUMMARY:' + e.summary, 'DESCRIPTION:' + e.description, 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n');
  const list = expandCalendar(ICAL, text, { from: '2027-01-01', to: '2028-12-31', timeZone: 'Europe/Amsterdam' }).map((e) => birthday(e, 4));
  assert.deepEqual(list.map((e) => `${e.date} ${e.title}`).sort(), [
    '2027-01-02 Kim Test hat Geburtstag', '2027-02-28 Leap Test wird 27', '2027-05-03 Alex Test wird 40',
    '2028-01-02 Kim Test hat Geburtstag', '2028-02-29 Leap Test wird 28', '2028-05-03 Alex Test wird 41'
  ]);
  assert.equal(list[0].person, 4);
  assert.equal(birthday({ date: '2027-01-02', title: 'Party at Kim' }, 4).title, 'Party at Kim'); // typed by hand
});
test('only a calendar with the name for birthdays is one', () => {
  assert.ok(isBirthdays('Geburtstage') && isBirthdays('birthdays') && !isBirthdays('Alex') && !isEveryone('Geburtstage'));
});
