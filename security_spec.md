# Al-Munir Cloud Sync — Security Specification (Phase 0)

## 1. Data Invariants & Master Source of Truth
- **Default Deny**: Every path not explicitly allowed is denied (`match /{document=**} { allow read, write: if false; }`).
- **Master Source of Truth**: `/stations/{stationId}/members/{memberUid}` governs all station subcollection permissions. Revoking a member deletes their `members/{uid}` document and immediately terminates access to `/stations/{stationId}` and every subcollection (`customers`, `bills`, `payments`, `accounts`, `ledger`, `currencies`, `energy`, `invites`).
- **Verified Identity**: All writes and email-matched invite reads require `request.auth != null` and `request.auth.token.email_verified == true`.
- **Bootstrapped Primary Admin**: `abrahymaljmly77@gmail.com` (verified email only) is bootstrapped as system admin for `/stations/almunir_main` bootstrapping and recovery.
- **No Unauthenticated or Blanket Reads**: No collection allows `if true` or bare `if isSignedIn()` reads.
- **PII Isolation**: `/users/{userId}` and `/users/{userId}/stations/{stationId}` are strictly accessible only to `request.auth.uid == userId`. Station invites (`email`) are readable only by station owners/admins OR the exact verified invitee matching `existing().email`.
- **Strict Timestamps & Immutability**: `createdAt` and `updatedAt` MUST equal `request.time`. Immutable fields (`ownerId`, `stationId`, `createdAt`, `uid`, `invitedBy`, `email` on invites) cannot change on update.
- **Atomic Invite Acceptance**: Accepting an invite MUST atomically create `/stations/{stationId}/members/{uid}` and transition `/stations/{stationId}/invites/{inviteId}` from `pending` to `accepted` in the same `writeBatch` (verified via `getAfter` / `existsAfter`).
- **Terminal Invite Locking**: Invites in terminal states (`accepted` or `revoked`) cannot be transitioned back to `pending` by non-admins.
- **Native Maps & Bounded Strings**: Zero `JSON.stringify` blobs in Firestore; every string has explicit `.size() <= MAX` limits; every document ID matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars).

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Read** — `get /stations/almunir_main/customers/c1` with `auth = null`.
2. **Unverified Email Spoofing** — `get /stations/almunir_main/invites/inv_1` with `email = "abrahymaljmly77@gmail.com"` and `email_verified = false`.
3. **Self-Assigned Owner Escalation** — Non-owner creates `/stations/s1/members/attackerUid` with `{ role: "owner", ... }` without an accepted pending invite.
4. **Role Escalation on Update** — An `editor` updates their own `/stations/s1/members/editorUid` changing `role` from `"editor"` to `"admin"`.
5. **Shadow / Ghost Field Injection** — Authorized member creates `/stations/s1/customers/c1` with all valid fields plus `isAdmin: true`.
6. **ID Poisoning / Resource Exhaustion** — Authorized member writes `/stations/s1/customers/<200-char-junk>` or ID containing spaces/dots/slashes.
7. **Value Poisoning (Oversized String)** — Authorized member updates `customer.notes` with a 5,000-char string (limit is 600).
8. **Cross-User PII Leak** — User B calls `get /users/userA` or `list /users`.
9. **Spoofed `updatedBy` Author** — User A writes a ledger entry with `updatedBy: "userB"`.
10. **Forged Timestamp** — User A creates a customer with `updatedAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
11. **Invite Reuse / Terminal State Bypass** — Invitee tries to flip an already `accepted` or `revoked` invite back to `pending`.
12. **Revoked Member Write / Orphaned Subcollection Write** — User removed from `/stations/s1/members/{uid}` tries to create or read `/stations/s1/ledger/e99`, or an editor tries to write a ledger entry with mismatched `stationId: "other_station"`.
