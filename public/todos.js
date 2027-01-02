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
// The same words as in the window for the deadline. Next week turns into this week by itself.
export function dueText(due, now) {
  const weeksAgo = (dayNumber(weekEnds(now)[0]) - dayNumber(weekEnds(dayNumber(due))[0])) / 7;
  if (weeksAgo > 0) return weeksAgo === 1 ? 'Letzte Woche' : `Vor ${weeksAgo} Wochen`;
  if (dayNumber(due) < now) return `war bis ${dateText(due)}`;
  return ['Diese Woche', 'Spätestens nächste Woche'][weekEnds(now).indexOf(due)] ?? dateText(due);
}

const MAX_DONE = 20; // as many as the server keeps
export function doneText(done, now) {
  const ago = now - dayNumber(done);
  return ago < 1 ? 'Heute erledigt' : ago < 2 ? 'Gestern erledigt' : `Am ${dateText(done)} erledigt`;
}

// What the list shows: one list of what is open, and the last ones that were done. Those in justDone keep their place.
// Without dragging, what has no deadline yet is at the top, the newest first, and then it goes by deadline. What was under
// "Irgendwann", when the list still had that part, is at the end. The ones that someone dragged come in that order, and the others join them.
export function arrangeTodos(todos, now, justDone = new Set()) {
  const isDone = (t) => t.done && !justDone.has(t.id);
  const open = todos.map((todo, nth) => ({ todo, nth })).filter((t) => !isDone(t.todo)).map(({ todo, nth }) => {
    const left = todo.due ? dayNumber(todo.due) - now : null, age = now - dayNumber(todo.since);
    return { todo, nth, age, left, late: left !== null && left < 0, near: left === 0 || left === 1, part: todo.due ? 1 : todo.someday ? 2 : 0 };
  });
  return {
    open: inOrder(open, (a, b) => a.part - b.part || (a.part === 0 ? a.age - b.age || b.nth - a.nth : a.left - b.left || b.age - a.age)),
    done: todos.filter(isDone).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, MAX_DONE).map((todo) => ({ todo }))
  };
}
function inOrder(list, compare) {
  const isPlaced = (t) => t.todo.place != null;
  const out = list.filter(isPlaced).sort((a, b) => a.todo.place - b.todo.place);
  for (const t of list.filter((t) => !isPlaced(t)).sort(compare)) {
    const next = out.findIndex((other) => compare(t, other) < 0);
    out.splice(next < 0 ? out.length : next, 0, t);
  }
  return out;
}
