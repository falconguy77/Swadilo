/**
 * TablePass Firestore Security Rules Adversarial Test Specification ("Dirty Dozen").
 * Verifies all 12 security invariants against firestore.rules when run with the Firebase Emulator Suite.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  actor: { uid: string; email: string; email_verified: boolean } | null;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
  mitigatingRule: string;
}

export const DIRTY_DOZEN_TESTS: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Admin Self-Escalation on User Profile Create',
    actor: { uid: 'attacker1', email: 'attacker@example.com', email_verified: true },
    operation: 'create',
    path: '/users/attacker1',
    payload: {
      uid: 'attacker1',
      email: 'attacker@example.com',
      displayName: 'Attacker',
      role: 'admin',
      membershipActive: true,
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'isValidUser() restricts role strictly to consumer or partner',
  },
  {
    id: 2,
    name: 'PII Blanket Read on Another User Profile',
    actor: { uid: 'attacker1', email: 'attacker@example.com', email_verified: true },
    operation: 'get',
    path: '/users/victim1',
    expected: 'PERMISSION_DENIED',
    mitigatingRule: '/users/{userId} allow get restricts strictly to isOwner(userId) || isAdmin()',
  },
  {
    id: 3,
    name: 'Unverified Admin Email Spoofing',
    actor: { uid: 'spoof1', email: 'falcon.guy.77@gmail.com', email_verified: false },
    operation: 'list',
    path: '/users',
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'isAdmin() mandates request.auth.token.email_verified == true',
  },
  {
    id: 4,
    name: 'Shadow Update Ghost Field Injection',
    actor: { uid: 'consumer1', email: 'consumer@example.com', email_verified: true },
    operation: 'update',
    path: '/users/consumer1',
    payload: {
      displayName: 'Legit Name',
      isVerifiedAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'isValidUser() hasOnly() + affectedKeys().hasOnly() rejects unknown keys',
  },
  {
    id: 5,
    name: 'Partner Self-Approving Restaurant on Create',
    actor: { uid: 'partner1', email: 'partner@example.com', email_verified: true },
    operation: 'create',
    path: '/restaurants/evil-bistro',
    payload: {
      id: 'evil-bistro',
      name: 'Evil Bistro',
      status: 'approved',
      ownerId: 'partner1',
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'Non-admin create mandates incoming().status == "pending"',
  },
  {
    id: 6,
    name: 'Partner Escalating Restaurant Status on Update',
    actor: { uid: 'partner1', email: 'partner@example.com', email_verified: true },
    operation: 'update',
    path: '/restaurants/pending-rest-1',
    payload: {
      status: 'approved',
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'Partner update mandates incoming().status == existing().status and excludes status from affectedKeys().hasOnly()',
  },
  {
    id: 7,
    name: 'Orphaned Deal Creation for Non-Existent Restaurant',
    actor: { uid: 'partner1', email: 'partner@example.com', email_verified: true },
    operation: 'create',
    path: '/deals/orphan-deal',
    payload: {
      id: 'orphan-deal',
      restaurantId: 'does-not-exist',
      ownerId: 'partner1',
      title: '2-for-1 Fake',
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'exists(/databases/$(database)/documents/restaurants/$(incoming().restaurantId)) blocks orphans',
  },
  {
    id: 8,
    name: 'Consumer Self-Verifying Redemption on Create',
    actor: { uid: 'consumer1', email: 'consumer@example.com', email_verified: true },
    operation: 'create',
    path: '/redemptions/self-redeem-1',
    payload: {
      status: 'redeemed',
      userId: 'consumer1',
      verifiedBy: 'consumer1',
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'Redemption create mandates incoming().status == "pending" and forbids verifiedBy/redeemedAt',
  },
  {
    id: 9,
    name: 'Inactive Membership Redemption Bypass',
    actor: { uid: 'inactive1', email: 'inactive@example.com', email_verified: true },
    operation: 'create',
    path: '/redemptions/no-membership-1',
    payload: {
      status: 'pending',
      userId: 'inactive1',
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'get(/users/$(uid)).data.membershipActive == true required on redemption create',
  },
  {
    id: 10,
    name: 'Double Redemption Against Terminal Locked Voucher',
    actor: { uid: 'partner1', email: 'partner@example.com', email_verified: true },
    operation: 'update',
    path: '/redemptions/already-redeemed-1',
    payload: {
      status: 'redeemed',
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'Terminal state lock mandates existing().status == "pending"',
  },
  {
    id: 11,
    name: 'Partner Verifying Redemption Without Atomic Cooldown Lock',
    actor: { uid: 'partner1', email: 'partner@example.com', email_verified: true },
    operation: 'update',
    path: '/redemptions/pending-voucher-1',
    payload: {
      status: 'redeemed',
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'existsAfter(/cooldowns/{uid}_{dealId}) & getAfter() enforce atomic cooldown lock write',
  },
  {
    id: 12,
    name: 'Path ID Poisoning and Oversized Payload Exhaustion',
    actor: { uid: 'partner1', email: 'partner@example.com', email_verified: true },
    operation: 'create',
    path: '/restaurants/bad$id!!',
    payload: {
      description: 'A'.repeat(2000),
    },
    expected: 'PERMISSION_DENIED',
    mitigatingRule: 'isValidId() regex + strict .size() limits block invalid IDs and oversized strings',
  },
];
