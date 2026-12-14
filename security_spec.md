# PrayFirst Security Specification

## 1. Data Invariants
1. All `/users/{userId}` documents and subcollections (`/prayerHistory`, `/focusSessions`, `/quranState`) belong strictly to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. PII (`email`, `location` coordinates) is stored only inside `/users/{userId}` and is never exposed via list queries or cross-user reads.
3. `subscriptionTier` cannot be elevated via client writes (`subscriptionTier == 'free'` enforced on client create and immutable on client update).
4. `FocusSession` documents enforce terminal-state locking: once `status` is `'completed'` or `'cancelled'`, subsequent client updates are denied.
5. `createdAt` is immutable and must equal `request.time` on creation; `updatedAt` must equal `request.time` on both creation and updates.
6. `FamilyRelationship` documents require `shareConsistencyOnly == true` and only allow reads by `parentUid` or `childUid`, creation by `parentUid`, and status transitions (`pending` -> `active` | `revoked`) by `childUid` or `parentUid`.

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Cross-User Profile Read**: Authenticated User B reads `/users/userA` -> `PERMISSION_DENIED`.
2. **Identity Spoofing on Create**: User A creates `/users/userA` with `uid: "userB"` -> `PERMISSION_DENIED`.
3. **Shadow Field Injection**: User A creates `/users/userA` with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
4. **Privilege Escalation on Subscription**: User A updates `/users/userA` setting `subscriptionTier: "pro"` -> `PERMISSION_DENIED`.
5. **Unverified Email Write**: User with `email_verified: false` attempts write to `/users/userA` -> `PERMISSION_DENIED`.
6. **ID Poisoning**: User A writes `/users/userA/focusSessions/<200-char-invalid-id!>` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: User A writes `/users/userA` with backdated `createdAt` -> `PERMISSION_DENIED`.
8. **Immutable Field Mutation**: User A updates `/users/userA` altering `createdAt` or `uid` -> `PERMISSION_DENIED`.
9. **Terminal State Mutation**: User A updates a `FocusSession` whose existing `status == 'completed'` -> `PERMISSION_DENIED`.
10. **Array Exhaustion**: User A sends `protectedAppIds` with 100 items (> 40 limit) -> `PERMISSION_DENIED`.
11. **Blanket User List Scraping**: User A runs `list` on `/users` -> `PERMISSION_DENIED`.
12. **Family Link Privacy Bypass**: User C (neither `parentUid` nor `childUid`) reads or lists `/familyLinks` without matching UID -> `PERMISSION_DENIED`.
