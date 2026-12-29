// CALENDARS looks like "Alex=https://…/basic.ics; Kids=; Everyone=https://…/basic.ics".
// A name without an address is a person who has no calendar of their own.
export function parseCalendars(text = '') {
  return text.split(/[;\n]+/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const at = line.indexOf('=');
    const name = (at < 0 ? line : line.slice(0, at)).trim();
    const url = at < 0 ? '' : line.slice(at + 1).trim();
    return { name, url: /^(https:\/\/|http:\/\/localhost[:/])/.test(url) ? url : '' };
  }).filter((c) => c.name);
}
