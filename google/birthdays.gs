// Copies the birthdays in your Google Contacts to a separate calendar named "Geburtstage",
// because Google has no secret address for its own birthdays.
//
// It can only read your contacts. In Google Calendar it can only reach calendars that it made itself.
// Google does not let it hide that calendar with so few permissions, so do that once yourself:
// in Google Calendar, point at "Geburtstage", click the three dots and choose "Hide from list".
//
//   trialRun       shows the birthdays it finds, and changes nothing
//   setUp          makes the calendar, copies the birthdays, and repeats that every night
//   copyBirthdays  is what runs every night
//   undo           deletes the "Geburtstage" calendar and stops the nightly copy

// Names to leave out, exactly as in the list of the trial run. For example: ['Jane Doe', 'John Doe']
const LEAVE_OUT = [];

const NAME = 'Geburtstage';
const FIRST_YEAR = 2026; // the copies repeat every year from here on

function trialRun() {
  const found = findBirthdays();
  const lines = found.map((b) => `${two(b.day)}.${two(b.month)}.${b.year || '    '}  ${b.name}`);
  console.log(`Trial run, nothing was changed. Found ${found.length} birthdays:\n${lines.join('\n')}`);
}

function setUp() {
  oneAtATime(() => {
    if (!findCalendar()) makeCalendar();
    copy();
    stopNightly();
    ScriptApp.newTrigger('copyBirthdays').timeBased().everyDays(1).atHour(4).create();
    console.log('Done. New birthdays are copied every night.');
  });
}

function copyBirthdays() {
  oneAtATime(() => {
    if (findCalendar()) return copy();
    stopNightly();
    console.log(`The calendar "${NAME}" is gone, so the nightly copy has stopped. Run setUp to start again.`);
  });
}

function undo() {
  oneAtATime(() => {
    stopNightly();
    const id = findCalendar();
    if (id) Calendar.Calendars.remove(id);
    saved().deleteProperty('calendar');
    console.log(`Done. The calendar "${NAME}" and the nightly copy are gone. Your contacts and their birthdays are as they were.`);
  });
}

// Everyone in Google Contacts with a birthday, January first.
function findBirthdays() {
  const found = [];
  let pageToken;
  do {
    const page = People.People.Connections.list('people/me', { personFields: 'names,birthdays', pageSize: 1000, pageToken });
    for (const person of page.connections || []) {
      const name = (person.names?.[0]?.displayName || '').trim();
      const dates = (person.birthdays || []).map((b) => b.date).filter((d) => d?.month && d.day);
      const date = dates.find((d) => d.year) || dates[0]; // the same birthday can be there twice, once without the year
      if (name && date && !LEAVE_OUT.includes(name)) found.push({ contact: person.resourceName, name, year: date.year || 0, month: date.month, day: date.day });
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return found.sort((a, b) => a.month - b.month || a.day - b.day || a.name.localeCompare(b.name));
}

// Adds what is new, changes what is different and deletes what is no longer in the contacts.
function copy() {
  const id = saved().getProperty('calendar');
  const copies = new Map();
  const doubles = [];
  let pageToken;
  do {
    const page = Calendar.Events.list(id, { maxResults: 2500, pageToken });
    for (const event of page.items || []) {
      const contact = event.extendedProperties?.private?.contact;
      if (!contact) continue; // not made by this script
      if (copies.has(contact)) doubles.push(event); else copies.set(contact, event);
    }
    pageToken = page.nextPageToken;
  } while (pageToken);

  const birthdays = findBirthdays();
  if (!birthdays.length && copies.size) throw new Error('Google returned no birthdays at all, so the copies were left as they are.');

  let added = 0, changed = 0, deleted = 0;
  for (const birthday of birthdays) {
    const wanted = asEvent(birthday), now = copies.get(birthday.contact);
    copies.delete(birthday.contact);
    if (!now) { Calendar.Events.insert(wanted, id); added++; }
    else if (now.summary !== wanted.summary || now.description !== wanted.description || now.start.date !== wanted.start.date) {
      Calendar.Events.patch(wanted, id, now.id);
      changed++;
    } else continue;
    Utilities.sleep(150); // Google refuses many changes at once
  }
  for (const event of [...copies.values(), ...doubles]) {
    Calendar.Events.remove(id, event.id);
    deleted++;
    Utilities.sleep(150);
  }
  console.log(`${birthdays.length} birthdays: ${added} added, ${changed} changed, ${deleted} deleted.`);
}

// The planner reads the year of birth from the description.
function asEvent({ contact, name, year, month, day }) {
  const leapDay = month === 2 && day === 29; // on the last day of February in other years
  const start = new Date(Date.UTC(FIRST_YEAR, month - 1, leapDay ? 28 : day));
  const key = (date) => date.toISOString().slice(0, 10);
  return {
    summary: name,
    description: `Geburtsjahr: ${year || 'unbekannt'}`,
    start: { date: key(start) },
    end: { date: key(new Date(start.getTime() + 86400000)) },
    recurrence: [leapDay ? 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1' : 'RRULE:FREQ=YEARLY'],
    transparency: 'transparent',
    reminders: { useDefault: false, overrides: [] },
    extendedProperties: { private: { contact } }
  };
}

// The id of the calendar this script made, or null when there is none or you deleted it.
function findCalendar() {
  const id = saved().getProperty('calendar');
  if (!id) return null;
  try {
    Calendar.Calendars.get(id);
    return id;
  } catch (error) {
    if ([404, 410].includes(error.details?.code)) return null;
    throw error;
  }
}
function makeCalendar() {
  const calendar = Calendar.Calendars.insert({ summary: NAME, description: 'Copies of the birthdays in Google Contacts, for the family planner.', timeZone: Session.getScriptTimeZone() });
  saved().setProperty('calendar', calendar.id);
}
function stopNightly() {
  for (const trigger of ScriptApp.getProjectTriggers()) ScriptApp.deleteTrigger(trigger);
}
function oneAtATime(work) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { work(); } finally { lock.releaseLock(); }
}
const saved = () => PropertiesService.getScriptProperties();
const two = (n) => String(n).padStart(2, '0');
