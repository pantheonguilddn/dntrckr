import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(resolve(here, '../../../index.html'), 'utf8');

test('Online Roster control stays in the left navigation rail', () => {
  assert.match(html, /data-r20-presence-toggle title="Guild Presence" aria-label="Guild Presence"/);
  assert.match(html, /const presenceButton=rail\.querySelector\('\[data-r20-presence-toggle\]'\)/);
  assert.match(html, /presenceButton\.addEventListener\('click',\(\)=>setPresenceOpen\(pane\.hidden\)\)/);
  assert.doesNotMatch(html, /presenceButton=document\.createElement\('button'\)/);
  assert.doesNotMatch(html, /pantheon-presence-toggle/);
});

test('Online Roster header close button hides the whole panel', () => {
  assert.match(html, /collapseButton\.onclick=\(\)=>setPresenceOpen\(false\)/);
  assert.match(html, /collapseButton\.setAttribute\('aria-label','Close online roster'\)/);
});
