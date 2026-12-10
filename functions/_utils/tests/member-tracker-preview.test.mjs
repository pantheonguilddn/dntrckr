import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const html = readFileSync(resolve(root, 'index.html'), 'utf8');
const activityStart = html.indexOf('        function getGuildMemberLocalActivity(profile) {');
const previewStart = html.indexOf('        function getGuildTrackerPreviewMember(');
const end = html.indexOf('        async function loadGuildMemberExtras(profile) {', previewStart);
assert.ok(activityStart >= 0 && previewStart > activityStart && end > previewStart, 'member tracker preview helpers are present');
const source = html.slice(activityStart, html.indexOf('        function renderGuildSocialProfile(profile) {', activityStart)) + html.slice(previewStart, end);

const member = {
  id: 'member-42', name: 'Mysteln Owner', note:'SENSITIVE_MEMBER_NOTE',
  characterProfiles: [
    { name: 'Mysteln', job: 'Artillery', isMain: true },
    { name: 'Diabolina', job: 'Saleana', isMain: false }
  ]
};
const profile = {
  id: 'discord-42', memberId: 'member-42', pantheonName: 'Mysteln Owner',
  activitySnapshot: { completed: 3, eligible: 4, trackedCharacters: 2, rate: 75 },
  nextFocus: { characterName: 'Diabolina', isMain: false, tasks: [{ name: 'DDN HC' }], note: 'Focus on the remaining weekly task.' }
};
const cellStates = {
  Mysteln: { 'BDN HC': 'done', 'DDN HC': 'open', 'Bounty Slot 1': 'marked' },
  Diabolina: { 'BDN HC': 'done', 'DDN HC': 'done', 'Bounty Slot 1': 'marked' }
};
const elements = {
  'guild-social-profile-content': { innerHTML: '', querySelectorAll: () => [] },
  'guild-social-title': { textContent: '' },
  'guild-social-subtitle': { textContent: '', hidden: false }
};
const context = {
  document: { getElementById: id => elements[id] || null, querySelector: () => null },
  guildSocialActiveProfile: profile,
  guildSocialView: 'profile',
  guildTrackerPreviewMode: false,
  cloudData: {
    settings: {
      memberDirectory: [member],
      categories: [
        { name: 'Weeklies', group: 'Weeklies', tasks: ['BDN HC', 'DDN HC'] },
        { name: 'Bounty Board', group: 'Weeklies', tasks: ['Bounty Slot 1', 'Bounty Hidden Task'] },
        { name: 'Miscellaneous', group: 'Other', tasks: ['Bounty Hidden Task', 'Optional Activity'] }
      ]
    },
    cells: { Mysteln: { 'BDN HC': { note:'SENSITIVE_TASK_NOTE' } } },
    weeklyArchive: {
      '1780000000000': { taskOrder: ['BDN HC', 'DDN HC'], states: { Mysteln: 'dm', Diabolina: 'dd' } }
    }
  },
  weeklyTaskNames: ['BDN HC', 'DDN HC'],
  normalizeMemberDirectory: values => values,
  getMemberTrackedCharacterNames: () => ['Mysteln', 'Diabolina'],
  getCompletionTaskNames: tasks => tasks,
  getTrackerCellState: (charName, taskName) => cellStates[charName]?.[taskName] || 'open',
  getCellState: (charName, taskName) => cellStates[charName]?.[taskName] || 'open',
  safeObject: value => value && typeof value === 'object' ? value : {},
  identityMatchKey: value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, ''),
  escapeHTML: value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char])),
  Intl,
  Number,
  String,
  Set,
  Map,
  Array,
  Math,
  Object
};
vm.createContext(context);
vm.runInContext(source, context);
context.renderGuildTrackerPreview(profile);
const rendered = elements['guild-social-profile-content'].innerHTML;

assert.match(rendered, /READ-ONLY MEMBER REPORT/);
assert.match(rendered, /Mysteln/);
assert.match(rendered, /Diabolina/);
assert.match(rendered, /75%/);
assert.match(rendered, /weekly report/);
assert.match(rendered, /Show task breakdown/);
assert.match(rendered, /data-report-character/);
assert.match(rendered, /pt-report-task-list/);
assert.doesNotMatch(rendered, /<div class=\"pt-report-task\">/, 'task status rows are deferred until a character breakdown is expanded');
assert.doesNotMatch(rendered, /Bounty Hidden Task/);
assert.match(rendered, /75%/);
assert.doesNotMatch(rendered, /Bounty Board|Bounty Slot 1|Bounty Hidden Task/,
  'bounty task names and slots are not rendered in the preview');
assert.doesNotMatch(rendered, /SENSITIVE_MEMBER_NOTE|SENSITIVE_TASK_NOTE/,
  'member notes and per-task notes are not rendered');
assert.doesNotMatch(rendered, /discord-42|member-42/,
  'account/member identifiers are not rendered in the preview');
assert.doesNotMatch(rendered, /<input|<textarea|type="checkbox"|setCellState|setCellNote|SENSITIVE/, 
  'the preview has no edit controls or progress mutation calls');
assert.equal(context.guildTrackerPreviewMode, true);
assert.equal(context.guildSocialView, 'tracker-preview');
assert.equal(elements['guild-social-title'].textContent, 'Mysteln Owner · Tracker');

console.log('Member Tracker preview read-only rendering tests passed');
