import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LATEST, NEWS, newsSince } from '../public/news.js';

test('versions count up by one, newest first, and have short news', () => {
  NEWS.forEach((n, i) => {
    assert.equal(n.version, NEWS.length - i);
    assert.match(n.date, /^\d{4}-\d{2}-\d{2}$/);
    if (i) assert.ok(n.date <= NEWS[i - 1].date, `version ${n.version} is newer than the one after it`);
    assert.ok(n.items.length >= 1 && n.items.length <= 5, `version ${n.version} has 1 to 5 items`);
    for (const item of n.items) assert.ok(item.length <= 100, `too long: ${item}`);
  });
});

test('a device sees everything since its last version', () => {
  assert.deepEqual(newsSince(LATEST), []);
  assert.deepEqual(newsSince(LATEST - 2).map((n) => n.version), [LATEST, LATEST - 1]);
});
