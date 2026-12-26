import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  preserveMissingWeeklyArchives,
  preserveWeeklyArchiveDuringMemberDirectoryWrite,
  registeredCharacterNamesForMember,
  registrationWriteViolation
} from '../registration-guard.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const route = readFileSync(resolve(root, 'functions/api/cloud/b/[id].js'), 'utf8');

const session = {
  discordId: 'bio-discord-123456',
  username: 'Bio',
  label: 'Bio',
  role: 'member'
};
const previous = {
  settings: {
    memberDirectory: [
      { id: 'member-bio', name: 'Bio', trackerRosterId: 'stale-bio-roster', profileConfirmedDiscordId: session.discordId, characters: [], characterProfiles: [] },
      { id: 'member-other', name: 'Other', trackerRosterId: 'other-roster', profileConfirmedDiscordId: 'other-discord', characters: ['OtherChar'], characterProfiles: [] }
    ],
    rosters: [
      { id: 'current-bio-roster', name: 'Bio', characters: ['Levikins'] },
      { id: 'other-roster', name: 'Other', characters: ['OtherChar'] }
    ]
  },
  cells: {},
  weeklyArchive: {
    'week-older': {
      createdAt: 100,
      taskOrder: ['Weekly One'],
      rates: { Levikins: 50, OtherChar: 25 },
      states: { Levikins: 'd', OtherChar: 'm' }
    },
    'week-recent': {
      createdAt: 200,
      taskOrder: ['Weekly One'],
      rates: { Levikins: 60, OtherChar: 40 },
      states: { Levikins: 'dd', OtherChar: 'd' }
    }
  }
};

// The authenticated member's ownership projection includes the unique current roster
// even when the stored trackerRosterId is stale.
const bio = previous.settings.memberDirectory[0];
const bioNames = registeredCharacterNamesForMember(bio, previous.settings.rosters);
assert.equal(bioNames.has('levikins'), true);
assert.equal(bioNames.has('otherchar'), false);

// A stale whole-record sync that omits archived weeks must not become an archive deletion.
const staleNext = { ...structuredClone(previous), weeklyArchive: {} };
assert.equal(preserveMissingWeeklyArchives(previous, staleNext), 2);
assert.deepEqual(staleNext.weeklyArchive, previous.weeklyArchive);
assert.equal(registrationWriteViolation(previous, staleNext, session, { enforceForAdmin: true }), '');

// Character registration is a roster-only write. Even if the browser submits a
// hydrated five-week snapshot that omits canonical older weeks, preserve the entire
// committed archive for this request rather than returning an archive-deletion 403.
const registrationWrite = structuredClone(previous);
registrationWrite.weeklyArchive = { 'week-recent': { createdAt: 200, rates: { Levikins: 90 }, states: { Levikins: 'ddd' } } };
assert.equal(preserveWeeklyArchiveDuringMemberDirectoryWrite(previous, registrationWrite, true), true);
assert.deepEqual(registrationWrite.weeklyArchive, previous.weeklyArchive);
assert.equal(registrationWrite.weeklyArchive['week-older'].rates.OtherChar, 25);
assert.equal(registrationWriteViolation(previous, registrationWrite, session, { enforceForAdmin: true }), '', 'self-service roster edits cannot accidentally prune or rewrite weekly archives');
const ordinarySync = structuredClone(previous);
ordinarySync.weeklyArchive = {};
assert.equal(preserveWeeklyArchiveDuringMemberDirectoryWrite(previous, ordinarySync, false), false, 'ordinary owner-scoped analytics sync is not frozen by roster protection');

// A member's own archived analytics still update; a foreign character remains protected.
const ownUpdate = structuredClone(previous);
ownUpdate.weeklyArchive['week-recent'].rates.Levikins = 75;
assert.equal(registrationWriteViolation(previous, ownUpdate, session, { enforceForAdmin: true }), '');
const foreignUpdate = structuredClone(previous);
foreignUpdate.weeklyArchive['week-recent'].rates.OtherChar = 99;
assert.match(
  registrationWriteViolation(previous, foreignUpdate, session, { enforceForAdmin: true }),
  /Members cannot change weekly analytics for another character: "OtherChar"/
);

// The API restores omitted weeks before invoking the existing administrator-only deletion guard,
// and uses the same linked-roster ownership projection when preserving progress.
assert.match(route, /preserveWeeklyArchiveDuringMemberDirectoryWrite\(previous, next, memberDirectoryIntents\.length > 0\);[\s\S]*registrationWriteViolation\(previous, next/);
assert.match(route, /if \(!memberDirectoryIntents\.length\) preserveMissingWeeklyArchives\(previous, next\);/);
assert.match(route, /registeredCharacterNamesForMember\(member, rosters\)/);
assert.match(route, /registeredProgressNames\(progressOwner, previous\?\.settings\?\.rosters\)/);
console.log('Weekly archive member-sync safeguards passed');
