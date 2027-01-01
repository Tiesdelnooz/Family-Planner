import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ICAL from 'ical.js';
import { assignPerson, expandCalendar } from '../public/calendar.js';
import { iconFor } from '../public/icons.js';
import { cleanAddress, cleanName, freeColour, parseCalendars, photoBytes, tomorrow, weekdayOf } from '../src/config.js';
import { COLOURS, isEveryone, MAX_PEOPLE, RINGS } from '../public/who.js';

const text = readFileSync(new URL('./fixtures/family.ics', import.meta.url), 'utf8');
const read = (from, to) => expandCalendar(ICAL, text, { from, to, timeZone: 'Europe/Amsterdam' });
const on = (list, date) => list.filter((e) => e.date === date).map((e) => `${e.time} ${e.title}`);

test('shows UTC events in the family time zone, on the right day', () => {
  assert.deepEqual(on(read('2026-12-28', '2027-01-03'), '2026-12-31'), ["00:00 Late call", "20:00 New Year's Eve"]);
});
test('repeats weekly events, and respects removed, moved and cancelled ones', () => {
  const list = read('2026-12-14', '2027-01-17').filter((e) => e.title.includes('Swimming')).map((e) => `${e.date} ${e.time}`);
  assert.deepEqual(list.sort(), ['2026-12-19 10:00', '2027-01-03 11:30', '2027-01-16 10:00']);
});
test('keeps the clock time of a repeating event in summer and winter', () => {
  const list = read('2027-03-20', '2027-04-05').filter((e) => e.title.includes('Swimming'));
  assert.deepEqual(list.map((e) => `${e.date} ${e.time}-${e.end}`), ['2027-03-20 10:00-11:00', '2027-03-27 10:00-11:00', '2027-04-03 10:00-11:00']);
});
test('shows an event of several days on each day, and an evening one only on its own day', () => {
  const list = read('2026-12-28', '2027-01-03');
  assert.deepEqual(list.filter((e) => e.title === 'Holiday').map((e) => e.date), ['2026-12-28', '2026-12-29', '2026-12-30']);
  assert.deepEqual(on(list, '2027-01-01'), ['null Birthday <b>Sam</b>']);
});
test('gives an event to the person named in front of it', () => {
  const people = [{ name: 'Alex' }, { name: 'Kids' }];
  assert.deepEqual(assignPerson({ title: 'kids: Swimming' }, people, 0), { title: 'Swimming', person: 1 });
  assert.deepEqual(assignPerson({ title: 'Call: bank' }, people, 0), { title: 'Call: bank', person: 0 });
});
test('reads the calendar setting', () => {
  assert.deepEqual(parseCalendars('Alex=https://a.test/x.ics?k=1; Kids=;\n Eva = http://a.test/ ;'), [
    { name: 'Alex', url: 'https://a.test/x.ics?k=1' }, { name: 'Kids', url: '' }, { name: 'Eva', url: '' }
  ]);
  assert.deepEqual(parseCalendars(undefined), []);
});
test('never shows a calendar address as a name', () => {
  const url = 'https://calendar.google.com/calendar/ical/a%40b.test/private-1/basic.ics';
  const everyone = [{ name: 'Alle', url }];
  for (const text of [url, `"${url}"`, `=${url}`, `Alle = ${url}`, `Alle: ${url}`, url.replace('https', 'webcal'), `Alle=<${url}>;`]) {
    assert.deepEqual(parseCalendars(text), everyone, text);
  }
  assert.deepEqual(parseCalendars(`${url}; Papa=; Kids=`).map((c) => c.name), ['Alle', 'Papa', 'Kids']);
  assert.deepEqual(parseCalendars('someone@group.calendar.google.com'), []);
});
test('finds a picture for English and Dutch titles', () => {
  assert.equal(iconFor('Zwemles'), iconFor('Swimming'));
  assert.equal(iconFor('Xyz'), undefined);
});

test('finds a picture for German titles', () => {
  for (const [a, b] of [['Geburtstag Kim', 'birthday'], ['Schwimmen', 'swim'], ['Zahnarzt', 'dentist'], ['Kinderarzt', 'doctor'], ['Tierarzt', 'zoo'], ['Müll rausbringen', 'bins'], ['Weihnachten', 'christmas']]) {
    assert.ok(iconFor(a), a);
    assert.equal(iconFor(a), iconFor(b), a);
  }
});

test('checks names and links from the settings menu', () => {
  assert.equal(cleanName('  Kids   A '), 'Kids A');
  for (const bad of ['', ' ', 'a@b.test', 'https://a.test', 'x'.repeat(21)]) assert.equal(cleanName(bad), '', bad);
  assert.equal(cleanAddress(' webcal://a.test/x.ics '), 'https://a.test/x.ics');
  for (const bad of ['', 'a.test/x.ics', 'http://a.test/x.ics', 'javascript:alert(1)', 'https://a b.test']) assert.equal(cleanAddress(bad), '', bad);
});

test('gives the first free colour and takes only small JPEG photos', () => {
  assert.equal(freeColour([]), 0);
  assert.equal(freeColour([{ colour: 0 }, { colour: 2 }]), 1);
  assert.deepEqual([...photoBytes('/9j/4AAQ')], [255, 216, 255, 224, 0, 16]);
  for (const bad of ['', undefined, 5, '<svg>', 'iVBORw0KGgo=', '/9j/<b>', '/9j/' + 'A'.repeat(300_000)]) assert.equal(photoBytes(bad), null);
});

test('finds tomorrow in the family time zone, and the weekday', () => {
  assert.equal(tomorrow('Europe/Amsterdam', new Date('2026-12-30T22:59:00Z')), '2026-12-31');
  assert.equal(tomorrow('Europe/Amsterdam', new Date('2026-12-30T23:01:00Z')), '2027-01-01');
  assert.equal(weekdayOf('2026-12-28'), 0);
  assert.equal(weekdayOf('2027-01-03'), 6);
});

test('there is a colour for every person and name tag', () => {
  assert.equal(new Set(COLOURS).size, MAX_PEOPLE);
  assert.equal(new Set(RINGS).size, MAX_PEOPLE);
  assert.ok(isEveryone('Familie') && !isEveryone('Kita'));
});
