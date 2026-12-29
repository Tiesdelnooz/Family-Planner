// Copies the calendar library to where the browser can load it.
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const vendor = new URL('../public/vendor/', import.meta.url);
await mkdir(vendor, { recursive: true });
await copyFile(fileURLToPath(import.meta.resolve('ical.js')), new URL('ical.js', vendor));
