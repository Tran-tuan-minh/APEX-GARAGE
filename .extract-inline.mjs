import { readFileSync, writeFileSync } from 'node:fs';
const base = 'C:/Users/trant/pex-ev-cockpit/my-web/JDM cars/';
const html = readFileSync(base + 'index.html', 'utf8');
const matches = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
if (!matches.length) throw new Error('no inline module script found');
const biggest = matches.sort((a, b) => b.length - a.length)[0];
writeFileSync(base + '.inline-module-check.mjs', biggest, 'utf8');
console.log('extracted scripts:', matches.length, 'bytes:', Buffer.byteLength(biggest));
