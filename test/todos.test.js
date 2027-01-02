import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayNumber } from '../public/calendar.js';
import { ageText, arrangeTodos, doneText, dueText, weekEnds } from '../public/todos.js';
import { readTodo } from '../src/config.js';

const now = dayNumber('2027-01-01');
const todo = (text, since, more) => ({ id: text, text, since, due: null, someday: false, done: null, ...more });
const names = (list) => list.map((t) => t.todo.text);

test('ages and dates are written in words', () => {
  assert.deepEqual([0, 1, 5, 7, 20, 59, 60, 95].map(ageText),
    ['seit heute', 'seit gestern', 'seit 5 Tagen', 'seit 1 Woche', 'seit 2 Wochen', 'seit 8 Wochen', 'seit 2 Monaten', 'seit 3 Monaten']);
  assert.deepEqual(['2026-12-31', '2027-01-02', '2027-01-03', '2027-01-05', '2027-01-10', '2027-01-15'].map((d) => dueText(d, now)),
    ['war bis Do, 31.\u00a0Dez', 'Sa, 2.\u00a0Jan', 'Diese Woche', 'Di, 5.\u00a0Jan', 'Spätestens nächste Woche', 'Fr, 15.\u00a0Jan']);
  assert.deepEqual(['2026-12-28', '2026-12-27', '2026-12-21', '2026-12-20', '2026-12-13'].map((d) => dueText(d, now)),
    ['war bis Mo, 28.\u00a0Dez', 'Letzte Woche', 'Letzte Woche', 'Vor 2 Wochen', 'Vor 3 Wochen']);
  assert.equal(dueText('2027-01-03', dayNumber('2027-01-04')), 'Letzte Woche');
  assert.equal(dueText('2027-01-10', dayNumber('2027-01-04')), 'Diese Woche'); // on the next Monday
});

test('what has no deadline yet is at the top, then it goes by date', () => {
  const { open } = arrangeTodos([
    todo('old', '2026-11-01'), todo('far', '2026-12-20', { due: '2027-02-01' }), todo('tomorrow', '2027-01-01', { due: '2027-01-02' }),
    todo('late', '2026-12-30', { due: '2026-12-31' }), todo('new', '2027-01-01'), todo('newer', '2027-01-01'),
    todo('insurance', '2026-12-01', { someday: true }), todo('holiday', '2026-06-01', { someday: true }), todo('someday with a date', '2026-12-01', { someday: true, due: '2027-01-05' })
  ], now);
  assert.deepEqual(names(open), ['newer', 'new', 'old', 'late', 'tomorrow', 'someday with a date', 'far', 'holiday', 'insurance']);
  assert.deepEqual(names(open.filter((t) => t.late)), ['late']);
  assert.deepEqual(names(open.filter((t) => t.near)), ['tomorrow']);
});

test('dragged to-dos keep their order, others join them', () => {
  const dragged = [
    todo('c', '2026-12-30', { due: '2027-01-20', place: 0 }), todo('a', '2026-12-30', { due: '2027-01-03', place: 1 }), todo('b', '2026-12-30', { due: '2027-01-10', place: 2 }),
    todo('dated', '2027-01-01', { due: '2027-01-05' }), todo('last', '2027-01-01', { due: '2027-02-01' }), todo('someday', '2026-12-30', { someday: true, place: 1000 })
  ];
  assert.deepEqual(names(arrangeTodos(dragged, now).open), ['dated', 'c', 'a', 'b', 'last', 'someday']);
  assert.deepEqual(names(arrangeTodos([...dragged, todo('new', '2027-01-01'), todo('newer', '2027-01-01')], now).open).slice(0, 3), ['newer', 'new', 'dated']);
});

test('a week ends on Sunday', () => {
  assert.deepEqual(weekEnds(now), ['2027-01-03', '2027-01-10']); // a Friday
  assert.deepEqual(weekEnds(dayNumber('2027-01-03')), ['2027-01-03', '2027-01-10']);
  assert.deepEqual(weekEnds(dayNumber('2027-01-04')), ['2027-01-10', '2027-01-17']);
});

test('done to-dos are apart, the last one first', () => {
  const list = [todo('first', '2026-12-30', { done: '2026-12-31', doneAt: 1 }), todo('open', '2026-12-30'), todo('last', '2026-12-30', { done: '2027-01-01', doneAt: 3 }), todo('second', '2026-12-30', { done: '2027-01-01', doneAt: 2 })];
  const { open, done } = arrangeTodos(list, now);
  assert.deepEqual([names(open), names(done)], [['open'], ['last', 'second', 'first']]);
  const justNow = arrangeTodos(list, now, new Set(['last']));
  assert.deepEqual([names(justNow.open), names(justNow.done)], [['last', 'open'], ['second', 'first']]);
  assert.equal(arrangeTodos(Array.from({ length: 21 }, (_, i) => todo('t' + i, '2026-12-30', { done: '2027-01-01', doneAt: i })), now).done.at(-1).todo.text, 't1');
  assert.deepEqual(['2027-01-01', '2026-12-31', '2026-12-30'].map((d) => doneText(d, now)), ['Heute erledigt', 'Gestern erledigt', 'Am Mi, 30.\u00a0Dez erledigt']);
});

test('the server only takes complete and valid to-dos', () => {
  assert.deepEqual(readTodo({ isNew: true, text: '  Post   holen ', since: '2027-01-01' }), { isNew: true, text: 'Post holen', since: '2027-01-01' });
  assert.deepEqual(readTodo({ done: null, due: '2027-02-03', other: 1 }), { done: null, due: '2027-02-03' });
  assert.deepEqual(readTodo({ gone: true }), { gone: true });
  for (const bad of [null, {}, [], { text: ' ' }, { text: 'x'.repeat(101) }, { due: '2027-02-31' }, { since: null }, { someday: 1 }, { isNew: true, text: 'a' }]) assert.equal(readTodo(bad), null);
});
