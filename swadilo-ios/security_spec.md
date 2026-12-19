# TablePass Security Specification (Phase 0 TDD)

## 1. Core Data Invariants

1. **Identity & Privilege Separation**: Users may only create and update their own `/users/{uid}` document with `role` in `['consumer', 'partner']`. Self-assignment of `'admin'` is strictly impossible; admin status is verified exclusively via `/admins/{uid}` or the bootstrapped verified admin email (`email_verified == true`).
2. **PII Isolation**: `/users/{uid}` contains email addresses and membership status. Only the document owner or a verified admin may `get` it; only verified admins may `list` `/users`.
3. **Restaurant Moderation Integrity**: Non-admin partners may only create restaurants with `status == 'pending'` and `ownerId == request.auth.uid`. Partners cannot transition `status` to `'approved'` or `'rejected'`; only admins may moderate listings.
4. **Relational Deal Integrity**: Every `/deals/{dealId}` document must reference an existing `/restaurants/{restaurantId}` owned by the creator (or admin). Partners cannot spoof `restaurantApproved: true` on an unapproved restaurant.
5. **Membership & Cooldown Enforcement**: A consumer can only create a `'pending'` redemption if their `/users/{uid}.membershipActive == true`, the referenced deal is active and approved, and no unexpired `/cooldowns/{uid}_{dealId}` lock exists (`nextEligibleAt <= request.time`).
6. **Single-Use & Terminal State Locking**: Once a redemption transitions from `'pending'` to `'redeemed'` (by the restaurant owner or admin) or `'expired'`, it is permanently locked for non-admins. Expired vouchers (`expiresAt <= request.time`) cannot be verified as `'redeemed'`.
7. **Atomic Cooldown Lock**: Verifying a redemption (`status: 'pending' -> 'redeemed'`) must atomically create/update `/cooldowns/{userId}_{dealId}` in the same transaction (`existsAfter` + `getAfter`), preventing double-use or cooldown bypass.
8. **Temporal & Payload Integrity**: All `createdAt`, `updatedAt`, `redeemedAt`, and `lastRedeemedAt` timestamps must match `request.time`. All document IDs match `^[a-zA-Z0-9_-]+$`, all strings enforce `.size()` bounds, all day arrays are bounded to `<= 7` allowlisted day strings, and every write enforces strict `hasOnly()` key sets.

---

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Adversarial Payload / Action | Expected Result |
|---|---------------|-------------|------------------------------|-----------------|
| 1 | **Admin Self-Escalation** | `/users/attacker` | `create` with `{ role: "admin", ... }` | `PERMISSION_DENIED` |
| 2 | **PII Cross-Read** | `/users/victim` | `get` by `attacker` (non-admin) | `PERMISSION_DENIED` |
| 3 | **Email Spoofing** | `/users/victim` | `get` with `email: "falcon.guy.77@gmail.com"`, `email_verified: false` | `PERMISSION_DENIED` |
| 4 | **Shadow Ghost Field** | `/users/attacker` | `update` adding `{ isVerified: true, stripePaid: true }` | `PERMISSION_DENIED` |
| 5 | **Partner Self-Approval** | `/restaurants/evil-bistro` | `create` with `{ status: "approved", ownerId: "partner1" }` | `PERMISSION_DENIED` |
| 6 | **Status Escalation on Update** | `/restaurants/pending-1` | `update` by owner changing `status: "pending" -> "approved"` | `PERMISSION_DENIED` |
| 7 | **Orphaned Deal Creation** | `/deals/fake-deal` | `create` with `restaurantId: "nonexistent-rest"` | `PERMISSION_DENIED` |
| 8 | **Consumer Self-Redeem** | `/redemptions/r1` | `create` with `{ status: "redeemed", verifiedBy: "consumer1" }` | `PERMISSION_DENIED` |
| 9 | **Inactive Membership Bypass** | `/redemptions/r2` | `create` while `/users/consumer1.membershipActive == false` | `PERMISSION_DENIED` |
| 10 | **Double Redemption (Terminal Lock)** | `/redemptions/already-used` | `update` by partner on doc with `status: "redeemed"` | `PERMISSION_DENIED` |
| 11 | **Redeem Without Cooldown Lock** | `/redemptions/r3` | `update` `status: "redeemed"` without writing `/cooldowns/{uid}_{dealId}` | `PERMISSION_DENIED` |
| 12 | **ID / Payload Poisoning** | `/restaurants/bad$id!!` | `create` with invalid ID characters or 2KB description string | `PERMISSION_DENIED` |
