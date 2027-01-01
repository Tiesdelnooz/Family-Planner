// Copies the calendar library to where the browser can load it, and gives this version of the planner a name.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const pages = new URL('../public/', import.meta.url), vendor = new URL('vendor/', pages);
await mkdir(vendor, { recursive: true });
await copyFile(fileURLToPath(import.meta.resolve('ical.js')), new URL('ical.js', vendor));

// The name only changes when something the browser loads does.
const files = (await readdir(pages, { recursive: true, withFileTypes: true })).filter((f) => f.isFile() && f.name !== 'version.js')
  .map((f) => `${f.parentPath}/${f.name}`).sort();
const hash = createHash('sha256');
for (const file of files) hash.update(file.slice(fileURLToPath(pages).length)).update(await readFile(file));
await writeFile(new URL('version.js', vendor), `export const VERSION = '${hash.digest('hex').slice(0, 12)}';\n`);
