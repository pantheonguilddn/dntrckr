import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { registrationWriteViolation } from '../registration-guard.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const index = readFileSync(resolve(root, 'index.html'), 'utf8');

const session = {
  discordId: 'bio-discord-123456',
  username: 'Bio',
  label: 'Bio',
  role: 'member'
};

function makeRecords({ bioRosterId = 'bio-roster', bioRosterName = 'Bio', duplicateLegacyBioRosters = false } = {}) {
  const bio = {
    id: 'member-bio', name: 'Bio', trackerRosterId: bioRosterId,
    profileConfirmedDiscordId: session.discordId,
    characters: [], characterProfiles: []
  };
  const other = {
    id: 'member-other', name: 'Other', trackerRosterId: 'other-roster',
    profileConfirmedDiscordId: 'other-discord-123456',
    characters: ['OtherChar'], characterProfiles: [{ name: 'OtherChar', job: 'Artillery' }]
  };
  const rosters = [
    { id: bioRosterId || 'legacy-bio-roster', name: bioRosterName, characters: ['Levikins'] },
    { id: 'other-roster', name: 'Other', characters: ['OtherChar'] }
  ];
  if (duplicateLegacyBioRosters) rosters.push({ id: 'legacy-bio-roster-2', name: 'Bio', characters: ['AmbiguousChar'] });
  const record = {
    settings: {
      memberDirectory: [bio, other],
      rosters,
      memberRosterMasterVersion: 1,
      memberResetMarkers: {},
      categories: [], lootWeights: {},
      analyticsHistoryClearedAt: 0,
      analyticsHistoryClearedBy: '',
      teamBuilder: {}, versionControl: {},
      rateUpEvents: {}, uiTextOverrides: {}
    },
    cells: {},
    weeklyArchive: {
      'week-previous': {
        createdAt: 100,
        taskOrder: ['Weekly One'],
        rates: { Levikins: 50, OtherChar: 25 },
        states: { Levikins: 'd', OtherChar: 'm' }
      }
    },
    completionTiming: {},
    characterJobs: {}
  };
  return record;
}

const previous = makeRecords();
const nextOwnArchive = structuredClone(previous);
nextOwnArchive.weeklyArchive['week-previous'].rates.Levikins = 60;
nextOwnArchive.weeklyArchive['week-previous'].states.Levikins = 'dd';
assert.equal(
  registrationWriteViolation(previous, nextOwnArchive, session, { enforceForAdmin: true }),
  '',
  'Bio can update weekly analytics for Levikins when Levikins is present only on Bio’s uniquely linked legacy Tracker roster'
);

const nextForeignArchive = structuredClone(previous);
nextForeignArchive.weeklyArchive['week-previous'].rates.OtherChar = 99;
assert.match(
  registrationWriteViolation(previous, nextForeignArchive, session, { enforceForAdmin: true }),
  /Members cannot change weekly analytics for another character: "OtherChar"/,
  'Bio remains blocked from changing weekly analytics for another member'
);

const legacyByName = makeRecords({ bioRosterId: '', bioRosterName: 'Bio' });
legacyByName.settings.memberDirectory[0].trackerRosterId = '';
legacyByName.settings.memberRosterMasterVersion = 0;
const legacyByNameNext = structuredClone(legacyByName);
legacyByNameNext.weeklyArchive['week-previous'].rates.Levikins = 61;
assert.equal(
  registrationWriteViolation(legacyByName, legacyByNameNext, session, { enforceForAdmin: true }),
  '',
  'unique legacy owner-name roster fallback remains supported'
);

const ambiguousLegacy = makeRecords({ bioRosterId: '', bioRosterName: 'Bio', duplicateLegacyBioRosters: true });
ambiguousLegacy.settings.memberDirectory[0].trackerRosterId = '';
ambiguousLegacy.settings.memberRosterMasterVersion = 0;
const ambiguousNext = structuredClone(ambiguousLegacy);
ambiguousNext.weeklyArchive['week-previous'].rates.AmbiguousChar = 70;
ambiguousNext.weeklyArchive['week-previous'].states.AmbiguousChar = 'd';
assert.match(
  registrationWriteViolation(ambiguousLegacy, ambiguousNext, session, { enforceForAdmin: true }),
  /Members cannot change weekly analytics for another character: "AmbiguousChar"/,
  'ambiguous legacy roster name matches never grant ownership'
);

assert.match(index, /function memberRegisteredCharacterNames\(member, data = cloudData\)/, 'client ownership resolver accepts the same record used during sync');
assert.match(index, /const ownedNames = memberRegisteredCharacterNames\(own, candidate\)/, 'full-record sync uses linked-roster ownership from the candidate record');
console.log('Linked legacy Tracker roster ownership guard tests passed');
