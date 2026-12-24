# Security Specification — Doha Food Sales Sheet

## 1. Data Invariants
1. Default-deny catch-all at top of Firestore rules: no unauthenticated reads or writes anywhere.
2. Verified Google Auth (`request.auth != null && request.auth.token.email_verified == true`) is required for all reads and writes.
3. Bootstrap Owner is strictly verified email `bijoydutta871@gmail.com`. No unverified email string match is ever trusted.
4. Self-registration in `/members/{uid}` forbids self-assigning `owner` or `manager`: non-bootstrap users may ONLY create `role: "pending"` and `active: false`.
5. Managers cannot modify `role`/`active`, cannot access `/config/ownerSecrets`, `/activityLogs`, or `/backups`, cannot archive/restore/delete sheets, and cannot spoof `updatedByUid` or `actorUid`.
6. `/activityLogs/{logId}` is strictly append-only (`update: false`, `delete: false`).
7. All `createdAt` and `updatedAt` fields must equal `request.time`; `createdAt`, `date`, `uid`, and `email` are immutable after creation.
8. All string fields enforce `.size()` limits; all maps and lists enforce bounded `.size()` limits.
9. Document IDs are hardened via `isValidId()` regex `^[a-zA-Z0-9_\-]+$` (and date format `^\d{4}-\d{2}-\d{2}$` for `/sheets/{dateId}`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield PERMISSION_DENIED)
1. **Self-assigned Owner**: Pending user writes `/members/{uid}` with `{ role: "owner", active: true }`.
2. **Email Spoofing**: Unverified token (`email: "bijoydutta871@gmail.com"`, `email_verified: false`) reads `/sheets/2026-12-24`.
3. **PII Leak**: Manager calls `get`/`list` on `/members/{otherUid}`.
4. **Secret Leak**: Manager reads `/config/ownerSecrets`.
5. **Shadow Update**: Manager updates `/sheets/2026-12-24` adding ghost field `{ isAdmin: true }`.
6. **Archive Bypass**: Manager updates `/sheets/2026-12-24` setting `{ arch: true }`.
7. **Permanent Delete**: Manager calls `delete` on `/sheets/2026-12-24`.
8. **Actor Spoofing**: Manager creates `/activityLogs/log1` with `{ actorUid: "otherUid", actorRole: "owner" }`.
9. **Audit Tampering**: Owner tries to `update` or `delete` `/activityLogs/log1`.
10. **ID Poisoning**: User writes `/sheets/bad$$$id_1500chars...`.
11. **Timestamp Forgery**: User creates `/sheets/2026-12-24` with client-forged `createdAt: "2020-01-01T00:00:00Z"`.
12. **Value Poisoning**: Manager updates `/sheets/2026-12-24` setting `prev: 999999` (number instead of string) or 100KB `expr`.
