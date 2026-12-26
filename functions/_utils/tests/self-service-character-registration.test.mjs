import assert from 'node:assert/strict';
import { registrationWriteViolation } from '../registration-guard.js';

const session = {
  discordId: 'bio-discord-123456',
  username: 'Bio',
  label: 'Bio',
  role: 'member'
};

function record({ trackerRosterId = 'bio-roster', includeBioRoster = true } = {}) {
  const bio = {
    id: 'member-bio', name: 'Bio', trackerRosterId,
    profileConfirmedDiscordId: session.discordId,
    characters: ['Levikins'],
    characterProfiles: [{ name: 'Levikins', job: 'Artillery', trackerEnabled: true, isMain: true }]
  };
  const other = {
    id: 'member-other', name: 'Other', trackerRosterId: 'other-roster',
    profileConfirmedDiscordId: 'other-discord',
    characters: ['OtherChar'],
    characterProfiles: [{ name: 'OtherChar', job: 'Sniper', trackerEnabled: true, isMain: true }]
  };
  const rosters = [
    ...(includeBioRoster ? [{ id: 'bio-roster', name: 'Bio', characters: ['Levikins'] }] : []),
    { id: 'other-roster', name: 'Other', characters: ['OtherChar'] }
  ];
  return {
    settings: {
      memberDirectory: [bio, other], rosters,
      memberRosterMasterVersion: 1, memberResetMarkers: {},
      categories: [], lootWeights: {}, analyticsHistoryClearedAt: 0,
      analyticsHistoryClearedBy: '', teamBuilder: {}, versionControl: {}, characterJobs: { Levikins: { job: 'Artillery' } }
    },
    cells: {}, weeklyArchive: {}, completionTiming: {}, characterJobs: {}
  };
}

function addCharacter(next, { rosterId = next.settings.memberDirectory[0].trackerRosterId || 'bio-roster' } = {}) {
  const bio = next.settings.memberDirectory[0];
  bio.trackerRosterId = rosterId;
  bio.characters.push('NewChar');
  bio.characterProfiles.push({ name: 'NewChar', job: 'Saleana', trackerEnabled: true, isMain: false });
  let roster = next.settings.rosters.find(item => item.id === rosterId);
  if (!roster) {
    roster = { id: rosterId, name: 'Bio', characters: [] };
    next.settings.rosters.push(roster);
  }
  roster.characters = ['Levikins', 'NewChar'];
  next.settings.characterJobs.NewChar = { job: 'Saleana', updatedAt: 10, deviceId: session.discordId };
}

function removeCharacter(next) {
  const bio = next.settings.memberDirectory[0];
  bio.characters = bio.characters.filter(name => name !== 'Levikins');
  bio.characterProfiles = bio.characterProfiles.filter(profile => profile.name !== 'Levikins');
  next.settings.rosters[0].characters = [];
  delete next.settings.characterJobs.Levikins;
}

// A member can add/remove characters with an already-valid personal roster link.
{
  const before = record();
  const add = structuredClone(before); addCharacter(add);
  assert.equal(registrationWriteViolation(before, add, session, { enforceForAdmin: true }), '', 'own-character additions are allowed');
  const remove = structuredClone(before); removeCharacter(remove);
  assert.equal(registrationWriteViolation(before, remove, session, { enforceForAdmin: true }), '', 'own-character removals are allowed');
}

// The configured bootstrap administrator must also be able to manage their own
// characters with Admin Mode turned off; server enforcement still validates ownership.
{
  const adminOwnerSession = { ...session, role: 'admin', isBootstrapAdmin: true, personalOwnerName: 'Bio' };
  const before = record({ trackerRosterId: '', includeBioRoster: false });
  const next = structuredClone(before);
  addCharacter(next, { rosterId: 'member-roster-member-bio' });
  next.settings.rosters.find(item => item.id === 'member-roster-member-bio').characters = ['Levikins', 'NewChar'];
  assert.equal(registrationWriteViolation(before, next, adminOwnerSession, { enforceForAdmin: true }), '', 'an admin account can self-manage its own characters when Admin Mode is off');
}

// If the member has no roster ID yet, the normal self-service save may create the unique
// roster for the member. This must not require Admin Mode.
{
  const before = record({ trackerRosterId: '', includeBioRoster: false });
  const next = structuredClone(before);
  addCharacter(next, { rosterId: 'member-roster-member-bio' });
  next.settings.rosters.find(item => item.id === 'member-roster-member-bio').characters = ['Levikins', 'NewChar'];
  assert.equal(registrationWriteViolation(before, next, session, { enforceForAdmin: true }), '', 'a member can create their own missing Tracker roster link');
}

// A stale ID can recover to the one roster with the same owner name.
{
  const before = record({ trackerRosterId: 'deleted-old-bio-roster' });
  const next = structuredClone(before);
  addCharacter(next, { rosterId: 'bio-roster' });
  assert.equal(registrationWriteViolation(before, next, session, { enforceForAdmin: true }), '', 'a stale personal roster ID can recover by unique owner name');
}

// A valid roster link cannot be redirected, and another member's roster cannot be claimed.
{
  const before = record();
  const redirect = structuredClone(before);
  redirect.settings.memberDirectory[0].trackerRosterId = 'other-roster';
  assert.match(registrationWriteViolation(before, redirect, session, { enforceForAdmin: true }), /Tracker roster links are administrator-managed/);
  const foreign = structuredClone(before);
  // Bio cannot claim an IGN already registered to another Member Roster entry.
  foreign.settings.memberDirectory[0].characters.push('OtherChar');
  foreign.settings.memberDirectory[0].characterProfiles.push({ name: 'OtherChar', job: 'Saleana' });
  foreign.settings.rosters[0].characters.push('OtherChar');
  assert.match(registrationWriteViolation(before, foreign, session, { enforceForAdmin: true }), /already assigned to another member/);
}

// An ambiguous same-name roster must never be repaired automatically.
{
  const before = record({ trackerRosterId: 'deleted-old-bio-roster' });
  before.settings.rosters.push({ id: 'bio-roster-duplicate', name: 'Bio', characters: ['Ambiguous'] });
  const next = structuredClone(before);
  addCharacter(next, { rosterId: 'bio-roster' });
  next.settings.rosters.find(item => item.id === 'bio-roster').characters = ['Levikins', 'NewChar'];
  assert.notEqual(registrationWriteViolation(before, next, session, { enforceForAdmin: true }), '', 'ambiguous owner roster recovery remains blocked');
}

console.log('Self-service character registration authorization tests passed');
