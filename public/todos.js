import { dayKey, dayNumber } from './calendar.js';

const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MONTHS = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

// Days are numbers here, as in calendar.js.
export function ageText(days) {
  if (days < 1) return 'seit heute';
  if (days < 2) return 'seit gestern';
  if (days < 7) return `seit ${days} Tagen`;
  if (days < 60) { const weeks = Math.floor(days / 7); return `seit ${weeks} ${weeks === 1 ? 'Woche' : 'Wochen'}`; }
  return `seit ${Math.floor(days / 30)} Monaten`;
}
export function dateText(key) {
  const day = new Date(key);
  return `${DAYS[day.getUTCDay()]}, ${day.getUTCDate()}.\u00a0${MONTHS[day.getUTCMonth()]}`;
}

// The Sundays that end this week and the next one.
export function weekEnds(now) {
  const sunday = now + (7 - new Date(dayKey(now)).getUTCDay()) % 7;
  return [dayKey(sunday), dayKey(sunday + 7)];
}
// The same words as in the window where the deadline is chosen. Next week turns into this week by itself.
export function dueText(due, now) {
  const weeksAgo = (dayNumber(weekEnds(now)[0]) - dayNumber(weekEnds(dayNumber(due))[0])) / 7;
  if (weeksAgo > 0) return weeksAgo === 1 ? 'Letzte Woche' : `Vor ${weeksAgo} Wochen`;
  if (dayNumber(due) < now) return `war bis ${dateText(due)}`;
  return ['Diese Woche', 'Spätestens nächste Woche'][weekEnds(now).indexOf(due)] ?? dateText(due);
}

// What the list shows: the ones with a deadline by date, and the ones for someday by age. A done to-do stays until the end of the day.
// To-dos from before every one needed a deadline come after the ones that have it.
export function arrangeTodos(todos, now) {
  const all = todos.filter((t) => !t.done || dayNumber(t.done) >= now).map((todo) => {
    const left = todo.due ? dayNumber(todo.due) - now : Infinity;
    return { todo, age: Math.max(0, now - dayNumber(todo.since)), left, late: left < 0, near: left === 0 || left === 1 };
  });
  const isSoon = (t) => !t.todo.someday || t.todo.due;
  return {
    soon: all.filter(isSoon).sort((a, b) => (a.left === b.left ? b.age - a.age : a.left - b.left)),
    someday: all.filter((t) => !isSoon(t)).sort((a, b) => b.age - a.age)
  };
}
