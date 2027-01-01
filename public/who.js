// One colour per person: for their name tag, their events and their days.
export const COLOURS = ['#cfe3ff', '#ffd9a8', '#c9efd2', '#e6d8fb', '#ffd0dc', '#c5ecee', '#e2e6c4', '#e5cdb8'];
// The same colours, stronger, for the border around a picture.
export const RINGS = ['#9ac3fc', '#fcad2b', '#86d99e', '#cdaff6', '#fc9eb9', '#7cd4d9', '#c2c980', '#d8a77b'];
// The planner has room for this many people and name tags.
export const MAX_PEOPLE = 8;
// A name tag for everyone together, so not a person who can be there on a day.
export const isEveryone = (name) => /^(alle|everyone|family|iedereen|familie|gezin|allemaal|samen)$/i.test(name);
// A calendar with this name holds birthdays: not a person, no colour, and no place in the rows of names.
export const isBirthdays = (name) => /^(geburtstage?|birthdays?|verjaardag(en)?)$/i.test(name);
// Drawn faces for the people the planner starts with, used until they get a photo. Each is a list of [path, fill, stroke].
export const FACES = {
  mama: [
    ['M12 54c-2-10 0-21 2-27 2-10 9-16 18-16s16 6 18 16c2 6 4 17 2 27z', '#8a4b22'],
    ['M6 72c0-17 11-23 26-23s26 6 26 23z', '#2f62b5'],
    ['M17.5 30a14.5 14.5 0 1 0 29.0 0a14.5 14.5 0 1 0 -29.0 0', '#f6cfae'],
    ['M17 29c0-11 7-15 15-15s15 4 15 15c-6-1-11-4-14-8-3 4-8 7-16 8z', '#8a4b22'],
    ['M23.9 30a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0M35.9 30a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0', '#2b2320'],
    ['M27 37.5c2.5 3 7.5 3 10 0', 'none', '#b23a3a']
  ],
  papa: [
    ['M6 72c0-17 11-23 26-23s26 6 26 23z', '#d9771c'],
    ['M17 30a15 15 0 1 0 30 0a15 15 0 1 0 -30 0', '#f3c7a3'],
    ['M16 28c-1-13 7-17 16-17s17 4 16 17c-2-5-5-7-9-7-6 2-15 0-23 7z', '#5a3a26'],
    ['M17 32c0 11 7 15 15 15s15-4 15-15c-2 4-5 5-8 5H25c-3 0-6-1-8-5z', '#5a3a26'],
    ['M23.9 30a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0M35.9 30a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0', '#2b2320'],
    ['M28 40.5c2 2 6 2 8 0', 'none', '#fff']
  ],
  kita: [
    ['M9 19a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M39 19a8 8 0 1 0 16 0a8 8 0 1 0 -16 0', '#9a5f33'],
    ['M13 33a19 19 0 1 0 38 0a19 19 0 1 0 -38 0', '#b9773f'],
    ['M23 40a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', '#f3d9b8'],
    ['M22.4 29a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M36.4 29a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0', '#2b2320'],
    ['M28 36h8l-4 4z', '#2b2320', '#2b2320'],
    ['M32 40v2.500c-1 2.500-4 2.500-5 1M32 42.500c1 2.500 4 2.500 5 1', 'none', '#2b2320']
  ]
};
