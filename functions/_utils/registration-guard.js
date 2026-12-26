const obj = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const arr = value => Array.isArray(value) ? value : [];
const key = value => String(value || '').normalize('NFKC').trim().toLocaleLowerCase();
const compactKey = value => key(value).replace(/[\s._-]+/g, '');
const VALID_JOBS = new Set(['Adept','Physician','Gear Master','Shooting Star','Sniper','Artillery','Wind Walker','Tempest','Light Fury','Abyss Walker','Raven','Ripper','Saint','Inquisitor','Crusader','Guardian','Spirit Dancer','Blade Dancer','Dark Summoner','Soul Eater','Saleana','Elestra','Majesty','Smasher','Gladiator','Moonlord','Barbarian','Destroyer','Dark Avenger']);
const stable = value => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map(name => `${JSON.stringify(name)}:${stable(value[name])}`).join(',')}}`;
};
function cleanNames(value) {
  return arr(value).map(item => String(typeof item === 'object' ? (item?.name || item?.ign || '') : item || '').trim()).filter(Boolean);
}
function memberProjection(member) {
  if (!member) return null;
  const characters = cleanNames(member.characters).map(name => name.slice(0, 40));
  const rawProfiles = arr(member.characterProfiles);
  const byName = new Map(rawProfiles.map(profile => [key(String(profile?.name || profile?.ign || '').trim().slice(0, 40)), profile]));
  const names = [...new Set([...characters, ...rawProfiles.map(profile => String(profile?.name || profile?.ign || '').trim().slice(0, 40)).filter(Boolean)])];
  return {
    id: (String(member.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '') || ''),
    name: String(member.name || '').trim().slice(0, 60),
    note: String(member.note || '').trim().slice(0, 160),
    trackerRosterId: String(member.trackerRosterId || '').trim().replace(/[^a-zA-Z0-9_-]/g, ''),
    color: /^#[0-9a-f]{6}$/i.test(String(member.color || '')) ? String(member.color).toLowerCase() : '#7aa2f7',
    profileConfirmedDiscordId: String(member.profileConfirmedDiscordId || ''),
    profileConfirmedAt: Number(member.profileConfirmedAt) || 0,
    ledgerAccess: member.ledgerAccess === true,
    isBootstrapPersonalOwner: member.isBootstrapPersonalOwner === true,
    characters: names.map(name => {
      const profile = byName.get(key(name)) || {};
      return {
        name,
        job: VALID_JOBS.has(String(profile.job || '')) ? String(profile.job) : '',
        trackerEnabled: true,
        isMain: profile.isMain === true
      };
    })
  };
}
function rosterProjection(roster) {
  if (!roster) return null;
  return {
    id: String(roster.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, ''),
    name: String(roster.name || '').trim().slice(0, 30),
    color: /^#[0-9a-f]{6}$/i.test(String(roster.color || '')) ? String(roster.color).toLowerCase() : '#7aa2f7',
    characters: cleanNames(roster.characters).map(name => name.slice(0, 40)).sort((a, b) => key(a).localeCompare(key(b)))
  };
}
function keyed(items, fallback) {
  const out = new Map();
  for (const item of arr(items)) {
    const id = String(item?.id || '').trim() || fallback(item);
    if (id) out.set(id, item);
  }
  return out;
}
function candidatesFor(session) {
  const username = String(session?.username || '').trim();
  const label = String(session?.label || '').trim();
  const personalOwner = session?.isBootstrapAdmin === true ? String(session?.personalOwnerName || '').trim() : '';
  const labelOverrides = !!label && key(label) !== key(username);
  return [...new Set([personalOwner, ...(labelOverrides ? [label, username] : [username, label])].filter(Boolean))];
}
function memberMatchesOwner(member, candidates) {
  if (!member) return false;
  const name = String(member.name || '').trim().slice(0, 60);
  for (const candidate of candidates) if (key(name) === key(candidate)) return true;
  for (const candidate of candidates) {
    const compact = compactKey(candidate);
    if (compact && compactKey(name) === compact) return true;
  }
  return false;
}
function uniqueMemberForCandidate(members, candidate) {
  const exact = arr(members).filter(member => key(member?.name) === key(candidate));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const compact = compactKey(candidate);
  if (!compact) return null;
  const close = arr(members).filter(member => compactKey(member?.name) === compact);
  return close.length === 1 ? close[0] : null;
}

/**
 * Resolve one roster owner for one authenticated Discord identity.
 * The bootstrap admin's personal identity is explicitly configured as Cho by default;
 * Admin is a permission role, not a second roster owner. All other accounts continue to
 * prefer a unique confirmed Discord link, with label/username as a safe disambiguation.
 */
export function resolveDiscordOwnerMember(session, existingMembers) {
  const members = arr(existingMembers);
  const discordId = String(session?.discordId || '').trim();
  const personalOwnerName = session?.isBootstrapAdmin === true ? String(session?.personalOwnerName || '').trim() : '';

  // A confirmed Discord ID is the durable owner link. Resolve it before the bootstrap
  // personal-owner name because members are now allowed to change their Pantheon name.
  if (discordId) {
    const confirmed = members.filter(member => String(member?.profileConfirmedDiscordId || '').trim() === discordId);
    if (confirmed.length === 1) return confirmed[0];
    if (confirmed.length > 1) {
      // A duplicate legacy link can be disambiguated only while one old identity label
      // still points to exactly one linked record; otherwise fail closed.
      for (const candidate of [personalOwnerName, ...candidatesFor(session)].filter(Boolean)) {
        const preferred = uniqueMemberForCandidate(confirmed, candidate);
        if (preferred) return preferred;
      }
      return null;
    }
  }

  // Before a first confirmed link exists, the configured bootstrap roster name is
  // still the safe fallback. The first successful self-service rename confirms the ID.
  if (personalOwnerName) {
    const preferred = uniqueMemberForCandidate(members, personalOwnerName);
    if (!preferred) return null;
    const linkedDiscordId = String(preferred?.profileConfirmedDiscordId || '').trim();
    if (linkedDiscordId && linkedDiscordId !== discordId) return null;
    return preferred;
  }

  for (const candidate of candidatesFor(session)) {
    const match = uniqueMemberForCandidate(members, candidate);
    if (match) return match;
    const exactMatches = members.filter(member => key(member?.name) === key(candidate));
    const compactMatches = members.filter(member => compactKey(member?.name) === compactKey(candidate));
    if (exactMatches.length > 1 || (!exactMatches.length && compactMatches.length > 1)) return null;
  }
  return null;
}

function resolveOwnerCandidates(session, existingMembers) {
  const owner = resolveDiscordOwnerMember(session, existingMembers);
  const ownerName = String(owner?.name || '').trim();
  return ownerName ? [ownerName] : [];
}

/**
 * Members may establish or repair the Tracker roster link that belongs to their own
 * Member Roster entry as part of a self-service character add/remove. Only allow a link
 * change when the old ID is missing/stale and the new ID resolves to exactly one roster
 * carrying the same immutable owner name. A live old link or a roster belonging to a
 * different owner can never be reassigned by this path.
 */
function isSafeSelfServiceRosterLinkRepair(change, beforeMembers, beforeRosters, afterRosters) {
  const oldMember = change?.oldMember, newMember = change?.newMember;
  if (!oldMember || !newMember) return false;
  if (key(oldMember.name) !== key(newMember.name)) return false;
  const oldId = String(oldMember.trackerRosterId || '').trim();
  const newId = String(newMember.trackerRosterId || '').trim();
  if (!newId || oldId === newId) return false;

  // Never move a roster link that still resolves in the committed record.
  if (oldId && arr(beforeRosters).some(roster => String(roster?.id || '').trim() === oldId)) return false;
  // Stale IDs may not be shared with another member, and the target ID may not already
  // be linked to a different member.
  if (oldId && arr(beforeMembers).some(member => String(member?.id || '') !== String(oldMember.id || '') && String(member?.trackerRosterId || '').trim() === oldId)) return false;
  if (arr(beforeMembers).some(member => String(member?.id || '') !== String(oldMember.id || '') && String(member?.trackerRosterId || '').trim() === newId)) return false;

  const oldNameRosters = arr(beforeRosters).filter(roster => key(roster?.name) === key(oldMember.name));
  if (oldNameRosters.length > 1) return false;
  if (oldNameRosters.length === 1 && String(oldNameRosters[0]?.id || '').trim() !== newId) return false;

  const targetById = arr(afterRosters).filter(roster => String(roster?.id || '').trim() === newId);
  const targetByName = arr(afterRosters).filter(roster => key(roster?.name) === key(newMember.name));
  if (targetById.length !== 1 || targetByName.length !== 1 || targetById[0] !== targetByName[0]) return false;

  // If the target ID existed before, it must already have represented this same owner.
  const priorTarget = arr(beforeRosters).filter(roster => String(roster?.id || '').trim() === newId);
  if (priorTarget.length > 1 || (priorTarget.length === 1 && key(priorTarget[0]?.name) !== key(oldMember.name))) return false;
  return true;
}

/**
 * Repair duplicate links created when the bootstrap admin was represented as both an
 * administrator pseudo-owner and a personal owner. Preserve every roster and character;
 * retain the verified Discord ID only on the configured personal owner (Cho by default).
 * Called only by authenticated server write handlers after normal ownership validation.
 */
export function repairBootstrapAdminOwnerLinks(record, session) {
  if (session?.isBootstrapAdmin !== true || !session?.discordId || !session?.personalOwnerName) return false;
  const settings = obj(record?.settings);
  const members = arr(settings.memberDirectory);
  const owner = resolveDiscordOwnerMember(session, members);
  if (!owner) return false;
  const discordId = String(session.discordId);
  const now = Date.now();
  let changed = false;
  for (const member of members) {
    if (member === owner) {
      if (member.isBootstrapPersonalOwner !== true) {
        member.isBootstrapPersonalOwner = true;
        changed = true;
      }
      if (String(member.profileConfirmedDiscordId || '').trim() !== discordId) {
        member.profileConfirmedDiscordId = discordId;
        member.profileConfirmedAt = now;
        changed = true;
      }
      continue;
    }
    if (String(member?.profileConfirmedDiscordId || '').trim() === discordId) {
      member.profileConfirmedDiscordId = '';
      member.profileConfirmedAt = 0;
      changed = true;
    }
  }
  if (changed) {
    settings.memberDirectory = members;
    settings.memberDirectoryUpdatedAt = Math.max(now, Number(settings.memberDirectoryUpdatedAt) || 0);
    settings.memberDirectoryUpdatedBy = discordId;
    record.settings = settings;
  }
  return changed;
}
function changedMapKeys(before, after, projection) {
  const a = keyed(before, item => String(item?.name || '').trim());
  const b = keyed(after, item => String(item?.name || '').trim());
  const changed = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    if (stable(projection(a.get(id))) !== stable(projection(b.get(id)))) changed.push({ id, before: a.get(id), after: b.get(id) });
  }
  return changed;
}
export function registeredCharacterNamesForMember(member, rosters = []) {
  // Match the client reset/ownership resolver: registered characters may be stored
  // directly on Member Roster, or on that member's explicitly linked legacy Tracker
  // roster. Only a unique roster link is accepted; ambiguous legacy name matches fail
  // closed and cannot grant access to another member's characters.
  const names = new Set([
    ...cleanNames(member?.characters).map(name => name.slice(0, 40)),
    ...arr(member?.characterProfiles).map(profile => String(profile?.name || profile?.ign || '').trim().slice(0, 40)).filter(Boolean)
  ].map(key).filter(Boolean));
  const rosterId = String(member?.trackerRosterId || '').trim();
  let linkedRoster = null;
  if (rosterId) {
    const idMatches = arr(rosters).filter(roster => String(roster?.id || '').trim() === rosterId);
    if (idMatches.length === 1) linkedRoster = idMatches[0];
  }
  // Some older member records retained a roster ID after the corresponding roster was
  // recreated with a new ID. A unique exact owner-name match is a safe recovery path;
  // ambiguous names remain unlinked and cannot grant ownership to another account.
  if (!linkedRoster) {
    const nameMatches = arr(rosters).filter(roster => key(roster?.name) === key(member?.name));
    if (nameMatches.length === 1) linkedRoster = nameMatches[0];
  }
  for (const name of cleanNames(linkedRoster?.characters)) {
    const normalized = key(name.slice(0, 40));
    if (normalized) names.add(normalized);
  }
  return names;
}

/**
 * A regular member's whole-record sync may be based on an older local snapshot that does
 * not contain every archived week currently committed in D1. Restore any omitted week
 * before authorization checks. This is not permission to delete history: administrator
 * archive pruning remains available only through an explicit Admin View write.
 */
export function preserveMissingWeeklyArchives(previousRecord, nextRecord) {
  if (!nextRecord || typeof nextRecord !== 'object') return 0;
  const previousArchive = obj(previousRecord?.weeklyArchive);
  const incomingArchive = { ...obj(nextRecord.weeklyArchive) };
  let restored = 0;
  for (const [weekKey, week] of Object.entries(previousArchive)) {
    if (!Object.prototype.hasOwnProperty.call(incomingArchive, weekKey)) {
      incomingArchive[weekKey] = week;
      restored++;
    }
  }
  nextRecord.weeklyArchive = incomingArchive;
  return restored;
}

/**
 * A self-service Member Roster save is not a weekly-analytics write. The browser's
 * hydrated snapshot may be shorter than the canonical data_records archive (for
 * example, /latest overlays a five-week D1 archive window). Keep the committed
 * archive byte-for-byte for this transaction so adding/removing a character cannot
 * accidentally look like privileged history pruning. Normal owner-scoped weekly
 * analytics saves continue through the regular authorization path when no roster
 * intent is present; Admin View retains explicit archive-pruning behavior.
 */
export function preserveWeeklyArchiveDuringMemberDirectoryWrite(previousRecord, nextRecord, hasMemberDirectoryIntent = false) {
  if (!hasMemberDirectoryIntent || !nextRecord || typeof nextRecord !== 'object') return false;
  nextRecord.weeklyArchive = { ...obj(previousRecord?.weeklyArchive) };
  return true;
}

/**
 * Protect the canonical Member Roster, its projected Tracker rosters, and character jobs
 * when a regular member writes the shared `pantheon-main` record. Character progress,
 * archives, timing, and reset markers are limited to the signed-in owner's registered data.
 * Returns a user-facing violation string or an empty string when permitted.
 */
export function registrationWriteViolation(previousRecord, nextRecord, session, options = {}) {
  if (session?.role === 'admin' && options?.enforceForAdmin !== true) return '';
  const initialCandidates = candidatesFor(session);
  const before = obj(previousRecord?.settings);
  const after = obj(nextRecord?.settings);
  const sessionDiscordId = String(session?.discordId || '').trim();
  const confirmedDiscordOwners = sessionDiscordId ? arr(before.memberDirectory).filter(member => String(member?.profileConfirmedDiscordId || '').trim() === sessionDiscordId) : [];
  if (!initialCandidates.length && confirmedDiscordOwners.length !== 1) return 'Your Discord identity could not be linked to a member name. Ask an administrator to configure your roster match.';

  // Guild-wide reset markers are system-owned. Participants update only their own
  // per-roster marker, so no member can advance the guild-wide reset state.
  const beforeDailyReset = Number(previousRecord?.lastDailyReset) || 0;
  const afterDailyReset = Number(nextRecord?.lastDailyReset) || 0;
  const beforeWeeklyReset = Number(previousRecord?.lastWeeklyReset) || 0;
  const afterWeeklyReset = Number(nextRecord?.lastWeeklyReset) || 0;
  if (beforeDailyReset > 0 && beforeDailyReset !== afterDailyReset) return 'The guild-wide daily reset marker is administrator-managed.';
  if (beforeWeeklyReset > 0 && beforeWeeklyReset !== afterWeeklyReset) return 'The guild-wide weekly reset marker is administrator-managed.';

  // Keep guild-wide configuration administrator-managed at the API boundary too.
  // Members still may update their own registrations and routine tracking progress,
  // but cannot bypass hidden management controls by editing the shared record directly.
  const adminManagedSettings = [
    ['categories', 'Dungeon Registration', value => arr(value)],
    ['lootWeights', 'Loot Weights', value => obj(value)],
    ['analyticsHistoryClearedAt', 'Analytics history clearing', value => Number(value) || 0],
    ['analyticsHistoryClearedBy', 'Analytics history clearing', value => String(value || '')]
  ];
  for (const [field, label, normalize] of adminManagedSettings) {
    if (stable(normalize(before[field])) !== stable(normalize(after[field]))) {
      return `${label} can only be changed by a Pantheon administrator.`;
    }
  }
  const beforeTeamBuilder = obj(before.teamBuilder);
  const afterTeamBuilder = obj(after.teamBuilder);
  if (!!beforeTeamBuilder.splitPartyMechanic !== !!afterTeamBuilder.splitPartyMechanic) {
    return 'The Split Party Mechanic setting can only be changed by a Pantheon administrator.';
  }
  const versionFields = [
    'lastCheckpointAt', 'lastCheckpointBy', 'lastCheckpointLabel', 'lastCheckpointKind',
    'lastVersionedWriteAt', 'lastGlobalSignature', 'globalBaselineSignature',
    'revisionBinId', 'revisionBinUpdatedAt', 'revisionBinUpdatedBy', 'versioningEnabled'
  ];
  const versionProjection = value => {
    const source = obj(value);
    const out = {};
    for (const field of versionFields) {
      if (field.endsWith('At')) out[field] = Number(source[field]) || 0;
      else if (field === 'versioningEnabled') out[field] = source[field] !== false;
      else out[field] = String(source[field] || '');
    }
    return out;
  };
  if (stable(versionProjection(before.versionControl)) !== stable(versionProjection(after.versionControl))) {
    return 'Version History and savepoint controls are administrator-managed.';
  }

  const beforeMembers = arr(before.memberDirectory);
  const afterMembers = arr(after.memberDirectory);
  const beforeRosters = arr(before.rosters);
  const afterRosters = arr(after.rosters);
  const candidates = resolveOwnerCandidates(session, beforeMembers);
  if (!candidates.length) return 'Your Discord identity matches more than one Member Roster owner. Ask an administrator to resolve the duplicate names.';
  const seenOwnerNames = new Map();
  for (const member of afterMembers) {
    const ownerKey = key(member?.name);
    if (!ownerKey) continue;
    if (seenOwnerNames.has(ownerKey) && seenOwnerNames.get(ownerKey) !== String(member?.id || '')) {
      return `The owner name \"${String(member?.name || '').trim()}\" already has a Member Roster registration.`;
    }
    seenOwnerNames.set(ownerKey, String(member?.id || ''));
  }
  const beforeMasterVersion = Number(before.memberRosterMasterVersion) || 0;
  const afterMasterVersion = Number(after.memberRosterMasterVersion) || 0;
  const cleanInitialSetup = beforeMasterVersion === 0 && afterMasterVersion === 1 && beforeMembers.length === 0 && afterMembers.length <= 1 && arr(before.rosters).length === 0;
  if (beforeMasterVersion !== afterMasterVersion && !cleanInitialSetup) {
    return 'The shared Member Roster version is administrator-managed. Ask an administrator to complete the initial roster migration.';
  }
  const beforeMembersById = keyed(beforeMembers, member => key(member?.name));
  const afterMembersById = keyed(afterMembers, member => key(member?.name));

  const changedMembers = [];
  for (const id of new Set([...beforeMembersById.keys(), ...afterMembersById.keys()])) {
    const oldMember = beforeMembersById.get(id);
    const newMember = afterMembersById.get(id);
    if (stable(memberProjection(oldMember)) !== stable(memberProjection(newMember))) changedMembers.push({ id, oldMember, newMember });
  }
  for (const change of changedMembers) {
    if (change.oldMember && !memberMatchesOwner(change.oldMember, candidates)) {
      return 'Members can edit only their own character registration. Use the Member Roster or ask an administrator.';
    }
    if (change.newMember && !memberMatchesOwner(change.newMember, candidates)) {
      return 'Members can add or edit only their own character registration. Use the Member Roster or ask an administrator.';
    }
    if (change.oldMember && !change.newMember) {
      return 'You can remove characters from your own registration, but only an administrator can remove the member record itself.';
    }
    if (change.oldMember && change.newMember && key(change.oldMember.name) !== key(change.newMember.name)) {
      return 'The owner name for a registered member is administrator-managed.';
    }
    if (change.oldMember && change.newMember && (change.oldMember.ledgerAccess === true) !== (change.newMember.ledgerAccess === true)) {
      return 'Shared Ledger access is administrator-managed.';
    }
    if (change.oldMember && change.newMember && (change.oldMember.isBootstrapPersonalOwner === true) !== (change.newMember.isBootstrapPersonalOwner === true)) {
      return 'The bootstrap personal-owner link is administrator-managed.';
    }
    if (change.oldMember && change.newMember && String(change.oldMember.trackerRosterId || '') !== String(change.newMember.trackerRosterId || '') &&
        !isSafeSelfServiceRosterLinkRepair(change, beforeMembers, beforeRosters, afterRosters)) {
      return 'Tracker roster links are administrator-managed unless a missing or stale link can be uniquely repaired to your own roster.';
    }
  }

  // One tracker roster must never be attached to two member registrations. This also
  // blocks creating a fresh member record that points at another user's existing roster.
  const rosterOwners = new Map();
  for (const member of afterMembers) {
    const rosterId = String(member?.trackerRosterId || '').trim();
    if (!rosterId) continue;
    const ownerId = String(member?.id || key(member?.name));
    if (rosterOwners.has(rosterId) && rosterOwners.get(rosterId) !== ownerId) {
      return 'A Tracker roster is already linked to another member. Ask an administrator to resolve the duplicate roster link.';
    }
    rosterOwners.set(rosterId, ownerId);
  }

  // A character IGN may belong to only one owner, even if the browser is modified manually.
  const ownership = new Map();
  for (const member of afterMembers) {
    const memberId = String(member?.id || key(member?.name));
    for (const name of registeredCharacterNamesForMember(member, afterRosters)) {
      if (ownership.has(name) && ownership.get(name) !== memberId) return `The IGN "${name}" is already assigned to another member.`;
      ownership.set(name, memberId);
    }
  }

  const beforeOwnedMembers = beforeMembers.filter(member => memberMatchesOwner(member, candidates));
  const afterOwnedMembers = afterMembers.filter(member => memberMatchesOwner(member, candidates));
  const ownedResetRosterIds = new Set([...beforeOwnedMembers, ...afterOwnedMembers].map(member => String(member?.trackerRosterId || '').trim()).filter(Boolean));
  const beforeResetMarkers = obj(before.memberResetMarkers);
  const afterResetMarkers = obj(after.memberResetMarkers);
  for (const rosterId of new Set([...Object.keys(beforeResetMarkers), ...Object.keys(afterResetMarkers)])) {
    if (stable(beforeResetMarkers[rosterId]) !== stable(afterResetMarkers[rosterId]) && !ownedResetRosterIds.has(rosterId)) {
      return 'Members can update automatic reset markers only for their own registered characters.';
    }
  }
  const beforeOwnedRosterIds = new Set(beforeOwnedMembers.map(member => String(member?.trackerRosterId || '')).filter(Boolean));
  const beforeOwnedRosterNames = new Set(beforeOwnedMembers.map(member => key(member?.name)).filter(Boolean));
  const afterOwnedRosterIds = new Set(afterOwnedMembers.map(member => String(member?.trackerRosterId || '')).filter(Boolean));
  const afterOwnedRosterNames = new Set(afterOwnedMembers.map(member => key(member?.name)).filter(Boolean));
  const oldConfirmedIds = new Set(beforeOwnedMembers.map(member => String(member?.profileConfirmedDiscordId || '')).filter(Boolean));
  const currentDiscordId = String(session?.discordId || '');
  for (const member of afterOwnedMembers) {
    const confirmedId = String(member?.profileConfirmedDiscordId || '');
    if (confirmedId && confirmedId !== currentDiscordId && !oldConfirmedIds.has(confirmedId)) {
      return 'You can confirm only your own Discord identity. Ask an administrator to resolve the member account mapping.';
    }
  }
  if (afterMasterVersion >= 1) {
    const linkedRosterIds = new Set();
    for (const roster of afterRosters) {
      const rosterId = String(roster?.id || '').trim();
      const owners = afterMembers.filter(member => String(member?.trackerRosterId || '').trim() === rosterId);
      if (!rosterId || owners.length !== 1) {
        return 'Every Tracker roster must be linked to exactly one Member Roster entry. Ask an administrator to repair unlinked or duplicate rosters.';
      }
      if (linkedRosterIds.has(rosterId)) return 'Duplicate Tracker roster IDs are not allowed.';
      linkedRosterIds.add(rosterId);
      const expectedName = String(owners[0]?.name || '').trim().slice(0, 30);
      if (key(roster.name) !== key(expectedName)) {
        return 'Tracker roster names and member ownership are administrator-managed.';
      }
    }
    for (const member of afterMembers) {
      const rosterId = String(member?.trackerRosterId || '').trim();
      if (!rosterId || !afterRosters.some(roster => String(roster?.id || '').trim() === rosterId)) {
        return 'Each registered member must have exactly one linked Tracker roster. Ask an administrator to repair the roster link.';
      }
    }
  }
  for (const change of changedMapKeys(beforeRosters, afterRosters, rosterProjection)) {
    // Existing roster ownership is established from the OLD record. A member must not
    // be able to claim someone else's roster by changing their own trackerRosterId.
    if (change.before && !beforeOwnedRosterIds.has(String(change.before.id || '')) && !beforeOwnedRosterNames.has(key(change.before.name))) {
      return 'Members cannot edit another member’s Tracker roster.';
    }
    if (change.after && !afterOwnedRosterIds.has(String(change.after.id || '')) && !afterOwnedRosterNames.has(key(change.after.name))) {
      return 'Members cannot create or modify another member’s Tracker roster.';
    }
  }

  const allowedCharacterNames = new Set();
  for (const member of beforeOwnedMembers) for (const name of registeredCharacterNamesForMember(member, beforeRosters)) allowedCharacterNames.add(name);
  for (const member of afterOwnedMembers) for (const name of registeredCharacterNamesForMember(member, afterRosters)) allowedCharacterNames.add(name);

  // Universal View is read-only for characters that do not belong to the caller.
  // Enforce this against the full shared record at the API boundary as well as in the UI,
  // so a hand-crafted request cannot mark, unmark, reset, or edit another person's tasks.
  const beforeCells = obj(previousRecord?.cells);
  const afterCells = obj(nextRecord?.cells);
  for (const characterName of new Set([...Object.keys(beforeCells), ...Object.keys(afterCells)])) {
    if (stable(obj(beforeCells[characterName])) !== stable(obj(afterCells[characterName])) && !allowedCharacterNames.has(key(characterName))) {
      return `You can view progress for "${String(characterName).slice(0, 40)}", but only its registered owner can change it.`;
    }
  }

  // Weekly snapshots feed Activity Insights, so members may contribute their own
  // character snapshots but cannot rewrite or remove another owner's history.
  const beforeArchive = obj(previousRecord?.weeklyArchive);
  const afterArchive = obj(nextRecord?.weeklyArchive);
  for (const weekKey of new Set([...Object.keys(beforeArchive), ...Object.keys(afterArchive)])) {
    const oldWeek = beforeArchive[weekKey];
    const newWeek = afterArchive[weekKey];
    if (oldWeek && !newWeek) return 'Only an administrator can remove archived weekly analytics.';
    if (!oldWeek || !newWeek) {
      const entry = obj(newWeek);
      for (const field of ['rates', 'states']) for (const characterName of Object.keys(obj(entry[field]))) {
        if (!allowedCharacterNames.has(key(characterName))) return `Members cannot add weekly analytics for another character: "${String(characterName).slice(0, 40)}".`;
      }
      continue;
    }
    if (stable(oldWeek.taskOrder) !== stable(newWeek.taskOrder)) {
      return 'Weekly analytics task order is administrator-managed.';
    }
    for (const field of ['rates', 'states']) {
      const oldMap = obj(oldWeek[field]), newMap = obj(newWeek[field]);
      for (const characterName of new Set([...Object.keys(oldMap), ...Object.keys(newMap)])) {
        if (stable(oldMap[characterName]) !== stable(newMap[characterName]) && !allowedCharacterNames.has(key(characterName))) {
          return `Members cannot change weekly analytics for another character: "${String(characterName).slice(0, 40)}".`;
        }
      }
    }
  }

  const oldJobs = obj(before.characterJobs);
  const newJobs = obj(after.characterJobs);
  for (const name of new Set([...Object.keys(oldJobs), ...Object.keys(newJobs)])) {
    if (stable(oldJobs[name]) !== stable(newJobs[name]) && !allowedCharacterNames.has(key(name))) {
      return `Members cannot change the Class / Job record for "${name}" because it belongs to another character.`;
    }
  }
  return '';
}
