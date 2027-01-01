// Turns a calendar file into plain events, one per day that an event covers.
const DAY = 86400000;
export const dayNumber = (key) => Date.parse(key + 'T00:00:00Z') / DAY;
export const dayKey = (n) => new Date(n * DAY).toISOString().slice(0, 10);

function localiser(timeZone) {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  return (ms) => {
    const p = Object.fromEntries(format.formatToParts(ms).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
}

export function expandCalendar(ICAL, text, { from, to, timeZone }) {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz);
  const toLocal = localiser(timeZone);
  const local = (t) => {
    if (!t.isDate && t.zone && t.zone !== ICAL.Timezone.localTimezone) return toLocal(t.toUnixTime() * 1000);
    const s = t.toString();
    return { date: s.slice(0, 10), time: t.isDate ? null : s.slice(11, 16) };
  };
  const out = [];

  const add = (event, start, end) => {
    const a = local(start), b = local(end);
    const first = dayNumber(a.date);
    let last = first;
    if (start.isDate) last = Math.max(first, dayNumber(b.date) - 1);
    else if (end.toUnixTime() - start.toUnixTime() >= 86400) last = dayNumber(b.date) - (b.time === '00:00' ? 1 : 0);
    for (let n = Math.max(first, dayNumber(from)); n <= Math.min(last, dayNumber(to)); n++) {
      const firstDay = n === first;
      out.push({
        date: dayKey(n),
        time: firstDay ? a.time : null,
        end: firstDay && last === first && a.time !== b.time ? b.time : null,
        title: event.summary || 'Beschäftigt',
        location: event.location || '',
        ...birthYear(event.description)
      });
    }
  };

  const events = root.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c, { exceptions: [] }));
  const moved = new Map(); // uid -> start times replaced by a changed occurrence
  for (const e of events) {
    if (!e.isRecurrenceException()) continue;
    if (!moved.has(e.uid)) moved.set(e.uid, new Set());
    moved.get(e.uid).add(e.recurrenceId.toUnixTime());
  }
  const limit = (dayNumber(to) + 2) * 86400;
  const readEvent = (e) => {
    if (e.component.getFirstPropertyValue('status') === 'CANCELLED' || !e.startDate) return;
    if (!e.isRecurring() || e.isRecurrenceException()) {
      add(e, e.startDate, e.endDate);
      return;
    }
    const skip = moved.get(e.uid);
    const length = e.duration;
    const each = e.iterator();
    for (let t = each.next(); t && t.toUnixTime() < limit; t = each.next()) {
      if (skip?.has(t.toUnixTime())) continue;
      const end = t.clone();
      end.addDuration(length);
      add(e, t, end);
    }
  };
  for (const e of events) {
    try { readEvent(e); } catch (error) { console.warn('Skipped an event that could not be read', error); }
  }
  return out;
}

// The script in google/ writes the year of birth in the description, or that it is not known (0 here).
function birthYear(description) {
  const found = description?.match(/^Geburtsjahr: (\d{4}|unbekannt)/);
  return found ? { born: Number(found[1]) || 0 } : {};
}
// "Alex" on a birthday becomes "Alex wird 40". The card shows the name and the rest of it apart.
export function birthday(event, person) {
  const { born, ...rest } = event;
  const age = born ? Number(event.date.slice(0, 4)) - born : 0;
  const name = event.title, turns = born === undefined ? '' : age > 0 ? `wird ${age}` : 'hat Geburtstag';
  return { ...rest, title: `${name} ${turns}`.trim(), person, name, turns };
}

// "Kids: swimming" in a shared calendar belongs to Kids.
export function assignPerson(event, people, fallback) {
  const at = event.title.indexOf(':');
  const name = at > 0 ? event.title.slice(0, at).trim().toLowerCase() : '';
  const person = people.findIndex((p) => p.name.toLowerCase() === name);
  const title = event.title.slice(at + 1).trim();
  return person >= 0 && title ? { ...event, title, person } : { ...event, person: fallback };
}
