// Picks a small picture from the words in an event's title, in German, Dutch or English.
const ICONS = [
  [/birthday|verjaardag|jarig|party|feest|geburtstag|feier(?!tag)/, 'M4 21v-8h16v8zM2 21h20M4 16c2 2 3.500 2 5.300 0 1.800 2 3.600 2 5.400 0 1.800 2 3.300 2 5.300 0M8 13V9M12 13V9M16 13V9M8 5.500v.1M12 5.500v.1M16 5.500v.1'],
  [/swim|zwem|schwimm/, 'M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 21c2-2 4-2 6 0s4 2 6 0 4-2 6 0M5 13l6-4-3-3 5-2 4 8M19 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0'],
  [/football|soccer|voetbal|fußball|fussball|turnen|hockey|tennis|training|sport|gym|match|wedstrijd/, 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 8l4 3-1.500 4.500h-5L8 11zM12 8V3M16 11l4.500-2M14.500 15.500l3 4M9.500 15.500l-3 4M8 11L3.500 9'],
  [/dentist|tandarts|zahnarzt|orthodon|kieferortho/, 'M12 6C9 3 4 4 4 9c0 4 2 5 2.500 9 .3 3 2.500 3 3 0 .4-2.500 1-4 2.500-4s2.100 1.500 2.500 4c.5 3 2.700 3 3 0 .5-4 2.500-5 2.500-9 0-5-5-6-8-3z'],
  [/doctor|dokter|huisarts|hospital|ziekenhuis|vaccin|prik|(?<!tier)arzt|ärzt|krankenhaus|impf|blutabnahme/, 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z'],
  [/school|schule|kita\b|kindergarten|nursery|daycare|opvang|\bbso\b|creche|crèche|kdv/, 'M6 21V10a6 6 0 0 1 12 0v11zM9.500 4.500V3h5v1.500M9 21v-6h6v6M9 10h6'],
  [/library|bibliotheek|book|boek|bücherei|\bbuch\b/, 'M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14'],
  [/music|muziek|piano|guitar|gitaar|concert|choir|koor|dans|dance|musik|klavier|gitarre|\bchor\b|konzert|tanz/, 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
  [/film|movie|cinema|bioscoop|\bkino\b/, 'M3 9h18v11H3zM3 9l1-4 17-1-.5 3.500zM8 5l2 4M14 4.500l2 4M10.500 12.500v4l3.500-2z'],
  [/play ?date|spelen|speel|spielen|spieltreff/, 'M3 12h8v8H3zM13 12h8v8h-8zM8 3h8v8H8z'],
  [/holiday|vacation|vakantie|flight|vlucht|travel|reis|urlaub|ferien|(?<!aus)flug\b/, 'M4 8h16v12H4zM9 8V4h6v4M8 8v12M16 8v12'],
  [/bins?\b|kliko|afval|container|müll/, 'M4 7h16M6 7l1 14h10l1-14M9 7V4h6v3M10 11v6M14 11v6'],
  [/hair|kapper|friseur|frisör/, 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8.500 8L20 18M8.500 16L20 6'],
  [/forest|\bbos\b|walk|wandel|\bwald\b|wander|spazier|park|camping/, 'M12 3l6 8h-3l5 7H4l5-7H6zM12 18v3'],
  [/zoo|dierentuin|artis|\bvet\b|dierenarts|tierarzt|tierpark/, 'M12 12c-3 0-5 3-5 5.500S9 21 12 20c3 1 5 0 5-2.500S15 12 12 12zM6 11v.1M9.500 7v.1M14.500 7v.1M18 11v.1'],
  [/work\b|werk|office|kantoor|meeting|vergadering|arbeit|büro|besprechung/, 'M3 8h18v12H3zM9 8V4h6v4M3 13h18'],
  [/visit|bezoek|oma|opa|grand|friends|vrienden|logeren|oppas|babysit|besuch|freunde/, 'M3 12l9-8 9 8M5 10.500V21h14V10.500M10 21v-6h4v6'],
  [/new year|christmas|kerst|sinterklaas|oud en nieuw|nieuwjaar|easter|pasen|koningsdag|weihnacht|nikolaus|silvester|neujahr|ostern/, 'M12 3l2.800 5.800 6.200.8-4.500 4.400 1.100 6.300L12 17.300l-5.600 3 1.100-6.300L3 9.600l6.200-.8z']
];
const dot = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const candle = (x, colour) => [
  [`M${x - 3.5} 36h7v30h-7z`, colour],
  [`M${x} 21c5 6 5 13 0 13s-5-7 0-13`, '#fcad2b'],
  [`M${x} 27c2.5 3 2.5 7 0 7s-2.5-4 0-7`, '#fff0c2']
];
// The birthday cake, drawn in a box of 160 by 120 that starts at 0 16. Each shape is [path, fill, stroke].
export const CAKE = [
  ...candle(56, '#9ac3fc'), ...candle(80, '#fc9eb9'), ...candle(104, '#86d99e'),
  ['M8 127a72 8 0 1 0 144 0a72 8 0 1 0-144 0', '#d5dbe1'],
  ['M22 84h116v36c0 5-116 5-116 0z', '#f3d2a8'],
  ['M22 101h116v6H22z', '#fc9eb9'],
  ['M22 72c0-12 116-12 116 0v13c0 8-12 8-12 1 0 12-16 12-16 2 0 9-15 9-15 0 0 14-17 14-17 1 0 8-14 8-14-1 0 11-16 11-16 0 0 6-14 6-14-2 0 7-12 6-12-1z', '#fff', '#f6b6c8'],
  ...[[40, 72, '#fc9eb9'], [62, 69, '#9ac3fc'], [88, 70, '#fcad2b'], [112, 72, '#86d99e'], [126, 76, '#cdaff6'], [52, 78, '#fc9eb9'], [100, 77, '#9ac3fc']].map(([x, y, colour]) => [dot(x, y, 2.6), colour])
];
export const iconFor = (title) => ICONS.find(([words]) => words.test(title.toLowerCase()))?.[1];
