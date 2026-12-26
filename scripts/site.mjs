// Puts the page that lists the attempts at the root of dist, next to the built attempts.
import { cpSync } from 'node:fs';
cpSync(new URL('../site/', import.meta.url), new URL('../dist/', import.meta.url), { recursive: true });
