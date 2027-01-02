// What changed for the family in each version, newest first. CLAUDE.md says how to add one.
export const NEWS = [
  { version: 7, date: '2027-01-02', items: [
    'Ein bunter Funkenregen belohnt jetzt To-dos, die du rechtzeitig abhakst.'
  ] },
  { version: 6, date: '2027-01-02', items: [
    'Nach jedem Update zeigt dir der Planer, was neu ist.',
    'Alle Versionen stehen in den Einstellungen unter „Was ist neu?“.'
  ] },
  { version: 5, date: '2027-01-02', items: [
    'Am Handy wechselst du unten zwischen Woche und To-dos.',
    'To-dos sind jetzt eine einzige Liste. Tippe auf „Bis wann?“, um ein Datum zu setzen.',
    'To-dos lassen sich an den zwei Linien verschieben.',
    'Abhaken macht mehr Spaß, mit Konfetti beim letzten To-do.',
    'Der Planer hat ein eigenes Symbol für den Home-Bildschirm.'
  ] },
  { version: 4, date: '2027-01-01', items: [
    'Eine gemeinsame To-do-Liste ersetzt die Notizen.',
    'Wische nach links oder rechts, um Woche oder Monat zu wechseln.',
    'Geburtstage bekommen eine Torte und eine Girlande.',
    'Der Bildschirm bleibt an, und die Kalender werden jede Minute aktualisiert.',
    'Es gibt einen Knopf für das Vollbild und einen für Updates.'
  ] },
  { version: 3, date: '2026-12-31', items: [
    'Das Fenster für das Abendessen hat eine eigene Liste mit Gerichten.',
    'Der Monat ist kleiner und die Schrift runder.'
  ] },
  { version: 2, date: '2026-12-30', items: [
    'Bilder zeigen an jedem Tag, wer da ist.',
    'Die normale Woche legt fest, wer an welchem Wochentag da ist.',
    'In den Einstellungen änderst du Namen und Kalender.',
    'Heute ist größer und leichter zu erkennen.'
  ] },
  { version: 1, date: '2026-12-29', items: [
    'Der Familienplaner ist da: Woche, Monat und Abendessen, mit den Terminen aus Google Kalender.'
  ] }
];

export const LATEST = NEWS[0].version;
// Everything a device has not shown yet, also when it skipped a few versions.
export const newsSince = (seen) => NEWS.filter((n) => n.version > seen);
