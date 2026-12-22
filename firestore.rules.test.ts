/**
 * Static & structural security rules verification for Al-Munir Cloud Sync
 * (Dirty Dozen invariants documented in security_spec.md).
 *
 * Run against Firebase Emulator Suite with @firebase/rules-unit-testing when available.
 */
import fs from 'fs';
import assert from 'assert';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

// 1. Rules version & global default-deny safety net
assert(rules.includes("rules_version = '2';"), 'Must declare rules_version = 2');
assert(
  rules.indexOf('match /{document=**}') < rules.indexOf('match /users/{userId}'),
  'Global default-deny catch-all must appear first'
);
assert(rules.includes('allow read, write: if false;'), 'Global catch-all must deny read, write');

// 2. Every collection in firebase-blueprint.json has a matching block in firestore.rules
const expectedSegments = [
  'match /users/{userId}',
  'match /stations/{stationId}',
  'match /members/{memberUid}',
  'match /invites/{inviteId}',
  'match /customers/{customerId}',
  'match /bills/{billId}',
  'match /payments/{paymentId}',
  'match /accounts/{accountId}',
  'match /ledger/{entryId}',
  'match /currencies/{currencyId}',
  'match /energy/{recordId}',
  'match /activity/{logId}',
  'match /solarSystems/{systemId}',
  'match /solarReadings/{readingId}',
];
for (const seg of expectedSegments) {
  assert(rules.includes(seg), `Missing rule block: ${seg}`);
}
assert(Object.keys(blueprint.firestore).length === 15, 'Expected 15 blueprint Firestore paths');

// 3. No blanket unauthenticated or bare isSignedIn() reads/writes
assert(!/allow\s+(read|write|get|list)\s*:\s*if\s+true\s*;/.test(rules), 'Forbidden allow: if true');
assert(!/allow\s+(read|write|get|list)\s*:\s*if\s+isSignedIn\(\)\s*;/.test(rules), 'Forbidden bare isSignedIn()');

// 4. Email verification gate & bootstrapped admin
assert(rules.includes('request.auth.token.email_verified == true'), 'Must require email_verified == true');
assert(rules.includes('abrahymaljmly77@gmail.com'), 'Must bootstrap primary admin email');

// 5. Dirty Dozen structural assertions
const dirtyDozenChecks: Array<[string, RegExp]> = [
  ['1. Unauthenticated denied', /function isVerified\(\)/],
  ['2. Email spoofing blocked', /email_verified == true[\s\S]*email is string/],
  ['3. Self-assigned owner & non-admin station creation blocked', /match \/stations\/\{stationId\}[\s\S]*allow create: if isBootstrappedAdmin\(\)/],
  ['4. Role escalation blocked (admin/editor/collector only)', /existing\(\)\.role != 'owner'[\s\S]*incoming\(\)\.role in \['admin', 'editor', 'collector'\]/],
  ['5. Shadow/ghost fields blocked via hasOnly', /data\.keys\(\)\.hasOnly\(/],
  ['6. ID poisoning blocked via regex+size', /id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/],
  ['7. Oversized strings bounded', /isValidStr\(data\.notes, 600\)/],
  ['8. Cross-user PII blocked (users list false)', /allow list: if false;/],
  ['9. Spoofed updatedBy blocked', /data\.updatedBy == request\.auth\.uid/],
  ['10. Forged timestamps blocked via request.time', /incoming\(\)\.updatedAt == request\.time/],
  ['11. Atomic invite acceptance + terminal lock', /existing\(\)\.status == 'pending'[\s\S]*incoming\(\)\.status == 'accepted'[\s\S]*existsAfter/],
  ['12. Master Gate membership revocation check', /exists\(\/databases\/\$\(database\)\/documents\/stations\/\$\(stationId\)\/members\/\$\(request\.auth\.uid\)\)/],
  ['13. Collector restricted customer update fields', /isStationCollector\(stationId\)[\s\S]*hasOnly\(\[\s*'previousRead', 'currentRead', 'meter', 'balance', 'phone', 'updatedAt', 'updatedBy'\s*\]\)/],
  ['14. Collector isolated to own payments', /isStationCollector\(stationId\) && resource\.data\.updatedBy == request\.auth\.uid/],
  ['15. Activity audit log denies edits and restricts deletion to station admin/owner', /match \/activity\/\{logId\}[\s\S]*allow update: if false;[\s\S]*allow delete: if isValidId\(stationId\) && isValidId\(logId\) && \(isStationAdmin\(stationId\) \|\| isBootstrappedAdmin\(\)\);/],
  ['16. Solar systems restricted to full members', /match \/solarSystems\/\{systemId\}[\s\S]*isStationFullMember\(stationId\)/],
  ['17. Locked solar monthly readings cannot be deleted directly', /match \/solarReadings\/\{readingId\}[\s\S]*existing\(\)\.locked == false;/],
  ['18. Collector cannot self-leave or delete station membership', /match \/members\/\{memberUid\}[\s\S]*existing\(\)\.role in \['admin', 'editor'\]/],
  ['19. Collector cannot unlink active station link', /existing\(\)\.role != 'collector'[\s\S]*!exists\(\/databases\/\$\(database\)\/documents\/stations\/\$\(stationId\)\/members\/\$\(request\.auth\.uid\)\)/],
  ['20. Staff password accounts restricted to strict internal domain & password provider', /function isStaffAuthAccount\(\)[\s\S]*st_\[0-9a-f\]\{24\}@almunir-staff\\\\\.app[\s\S]*sign_in_provider == 'password'/],
  ['21. Email invite acceptance strictly requires verified email', /Action 3: Verified Google invitee[\s\S]*isVerified\(\)/],
  ['22. Uninvited staff password account cannot write users profile', /match \/users\/\{userId\}[\s\S]*isStaffAuthAccount\(\) && incoming\(\)\.activeStationId\.size\(\) > 0 && isStationMember\(incoming\(\)\.activeStationId\)/],
  ['23. Customer group code restricted to empty or 1-4', /function isValidGroupCode\(v\)[\s\S]*v in \['', '1', '2', '3', '4'\]/],
  ['24. Collector customer updates enforced to assignedGroup when set', /isStationCollector\(stationId\)[\s\S]*memberAssignedGroup\(stationId\) == '' \|\| existing\(\)\.get\('group', ''\) == memberAssignedGroup\(stationId\)/],
  ['25. Invite acceptance preserves admin-set assignedGroup and collectorCode', /incoming\(\)\.get\('assignedGroup', ''\) == get\([\s\S]*incoming\(\)\.get\('collectorCode', ''\) == get\(/],
  ['26. Station status restricted to active or suspended and owner-only toggle', /'status' in incoming\(\)[\s\S]*incoming\(\)\.status in \['active', 'suspended'\]/],
  ['27. Disabled members blocked from Master Gate and cannot self-reactivate', /memberDoc\(stationId\)\.get\('status', 'active'\) == 'active'[\s\S]*incoming\(\)\.get\('status', 'active'\) == existing\(\)\.get\('status', 'active'\)/],
  ['28. Co-admin role switching strictly bounded to collector/editor (cannot escalate to admin/owner)', /existing\(\)\.role in \['collector', 'editor'\][\s\S]*incoming\(\)\.role in \['collector', 'editor'\]/],
  ['29. Activity audit log readable by full members (including Accountant), immutable on update, and deletable only by owner/admin', /match \/activity\/\{logId\}[\s\S]*allow get: if isValidId\(stationId\) && isValidId\(logId\) && isStationFullMember\(stationId\);[\s\S]*allow list: if isValidId\(stationId\) && isStationFullMember\(stationId\) && resource\.data\.stationId == stationId;[\s\S]*allow update: if false;[\s\S]*allow delete: if isValidId\(stationId\) && isValidId\(logId\) && \(isStationAdmin\(stationId\) \|\| isBootstrappedAdmin\(\)\);/],
  ['30. Subscriber status (active/suspended) restricted to full members (owner/admin/editor) and blocked for collectors', /function isValidCustomer[\s\S]*'status' in data[\s\S]*data\.status in \['active', 'suspended'\][\s\S]*match \/customers\/\{customerId\}[\s\S]*isStationFullMember\(stationId\)[\s\S]*'group', 'status'[\s\S]*isStationCollector\(stationId\)[\s\S]*hasOnly\(\[\s*'previousRead', 'currentRead', 'meter', 'balance', 'phone', 'updatedAt', 'updatedBy'\s*\]\)/],
];
for (const [label, pattern] of dirtyDozenChecks) {
  assert(pattern.test(rules), `Failed Dirty Dozen guard: ${label}`);
}

console.log(`All ${dirtyDozenChecks.length} structural Firestore security assertions passed.`);
