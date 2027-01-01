import { dayNumber } from './calendar.js';

// How to-dos age: a slip of paper gets a deeper colour after one, two and four weeks.
const STEPS = [7, 14, 28];
const DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONTHS = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

// Days are numbers here, as in calendar.js.
const ageOf = (todo, now) => Math.max(0, now - dayNumber(todo.since));
const leftOf = (todo, now) => (todo.due ? dayNumber(todo.due) - now : Infinity);

export function ageText(days) {
  if (days < 1) return 'seit heute';
  if (days < 2) return 'seit gestern';
  if (days < 7) return `seit ${days} Tagen`;
  if (days < 60) { const weeks = Math.floor(days / 7); return `seit ${weeks} ${weeks === 1 ? 'Woche' : 'Wochen'}`; }
  return `seit ${Math.floor(days / 30)} Monaten`;
}
export function dueText(due, now) {
  const left = dayNumber(due) - now, day = new Date(due);
  const written = `${day.getUTCDate()}.\u00a0${MONTHS[day.getUTCMonth()]}`;
  if (left < 0) return `war bis ${written}`;
  if (left < 2) return left ? 'bis morgen' : 'bis heute';
  return left < 7 ? `bis ${DAYS[day.getUTCDay()]}` : `bis ${written}`;
}

// What the list shows: to-dos for soon, with a date within a week on top and then the oldest first, and the ones for someday.
// Something for someday moves up when its date comes near. A done to-do stays until the end of the day.
export function arrangeTodos(todos, now) {
  const all = todos.filter((t) => !t.done || dayNumber(t.done) >= now).map((todo) => {
    const age = ageOf(todo, now), left = leftOf(todo, now), near = left < 7;
    return { todo, age, left, near, late: left < 0, step: STEPS.filter((s) => age >= s).length, soon: !todo.someday || near, ask: false };
  });
  const soon = all.filter((t) => t.soon).sort((a, b) => b.near - a.near || (a.near ? a.left - b.left : 0) || b.age - a.age);
  // Old and without a date: still important? Only one question at a time.
  const oldest = soon.find((t) => !t.todo.done && !t.todo.gone && !t.todo.due && t.step === STEPS.length);
  if (oldest) oldest.ask = true;
  return { soon, someday: all.filter((t) => !t.soon).sort((a, b) => a.left - b.left || b.age - a.age) };
}
