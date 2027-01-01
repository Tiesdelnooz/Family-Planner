import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayNumber } from '../public/calendar.js';
import { ageText, arrangeTodos, dueText } from '../public/todos.js';
import { readTodo } from '../src/config.js';

const now = dayNumber('2027-01-01');
const todo = (text, since, more) => ({ id: text, text, since, due: null, someday: false, done: null, ...more });
const names = (list) => list.map((t) => t.todo.text);

test('ages and dates are written in words', () => {
  assert.deepEqual([0, 1, 5, 7, 20, 59, 60, 95].map(ageText),
    ['seit heute', 'seit gestern', 'seit 5 Tagen', 'seit 1 Woche', 'seit 2 Wochen', 'seit 8 Wochen', 'seit 2 Monaten', 'seit 3 Monaten']);
  assert.deepEqual(['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-04', '2027-01-08'].map((d) => dueText(d, now)),
    ['war bis 31.\u00a0Dez', 'bis heute', 'bis morgen', 'bis Montag', 'bis 8.\u00a0Jan']);
});

test('a date within a week comes first, then the oldest', () => {
  const { soon, someday } = arrangeTodos([
    todo('new', '2027-01-01'), todo('old', '2026-12-01'), todo('far', '2026-12-20', { due: '2027-02-01' }),
    todo('monday', '2026-12-30', { due: '2027-01-04' }), todo('late', '2026-12-30', { due: '2026-12-31' }),
    todo('holiday', '2026-06-01', { someday: true }), todo('insurance', '2026-12-01', { someday: true, due: '2027-01-05' })
  ], now);
  assert.deepEqual(names(soon), ['late', 'monday', 'insurance', 'old', 'far', 'new']);
  assert.deepEqual(names(someday), ['holiday']);
  assert.deepEqual(soon.map((t) => t.step), [0, 0, 3, 3, 1, 0]);
});

test('only the oldest one without a date is asked about, from four weeks on', () => {
  const asked = (list) => names(arrangeTodos(list, now).soon.filter((t) => t.ask));
  assert.deepEqual(asked([todo('a', '2026-11-01'), todo('b', '2026-10-01'), todo('c', '2026-09-01', { due: '2027-03-01' })]), ['b']);
  assert.deepEqual(asked([todo('a', '2026-12-05')]), []);
  assert.deepEqual(asked([todo('a', '2026-12-04')]), ['a']);
  assert.deepEqual(asked([todo('a', '2026-12-04', { done: '2027-01-01' })]), []);
});

test('done to-dos stay until the end of the day', () => {
  const { soon } = arrangeTodos([todo('today', '2026-12-30', { done: '2027-01-01' }), todo('before', '2026-12-30', { done: '2026-12-31' })], now);
  assert.deepEqual(names(soon), ['today']);
});

test('the server only takes complete and valid to-dos', () => {
  assert.deepEqual(readTodo({ isNew: true, text: '  Post   holen ', since: '2027-01-01' }), { isNew: true, text: 'Post holen', since: '2027-01-01' });
  assert.deepEqual(readTodo({ done: null, due: '2027-02-03', other: 1 }), { done: null, due: '2027-02-03' });
  assert.deepEqual(readTodo({ gone: true }), { gone: true });
  for (const bad of [null, {}, [], { text: ' ' }, { text: 'x'.repeat(101) }, { due: '2027-02-31' }, { since: null }, { someday: 1 }, { isNew: true, text: 'a' }]) assert.equal(readTodo(bad), null);
});
