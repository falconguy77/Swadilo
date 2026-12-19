import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { NextFunction, Request, Response } from 'express';
import { config } from './env.ts';
import { db, type DbUserRow } from './db.ts';

// Guarded initialization using ONLY projectId (zero IAM required for verifyIdToken)
let firebaseAdminAuth: ReturnType<typeof getAuth> | null = null;
if (config.firebaseProjectId) {
  const adminApp = getApps().length
    ? getApp()
    : initializeApp({ projectId: config.firebaseProjectId });
  firebaseAdminAuth = getAuth(adminApp);
}

export interface AuthenticatedRequest extends Request {
  user?: DbUserRow;
}

interface SessionJwtPayload {
  sub: string;
  role: 'consumer' | 'partner' | 'admin';
  email: string;
  typ: 'session';
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function issueSessionJwt(user: DbUserRow): string {
  const payload: SessionJwtPayload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    typ: 'session',
  };
  return jwt.sign(payload, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '7d',
  });
}

function getOrSyncFirebaseUser(
  uid: string,
  email: string,
  displayName: string,
  emailVerified: boolean
): DbUserRow {
  const normalizedEmail = email.trim().toLowerCase();
  const isBootstrappedAdmin = emailVerified && normalizedEmail === config.adminEmail;

  const existingById = db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as
    | DbUserRow
    | undefined;

  const now = new Date().toISOString();

  if (existingById) {
    if (isBootstrappedAdmin && existingById.role !== 'admin') {
      db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(
        'admin',
        now,
        existingById.id
      );
      return { ...existingById, role: 'admin', updated_at: now };
    }
    return existingById;
  }

  // Handle matching email row created before Firebase login
  const existingByEmail = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail) as
    | DbUserRow
    | undefined;
  if (existingByEmail) {
    if (isBootstrappedAdmin && existingByEmail.role !== 'admin') {
      db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(
        'admin',
        now,
        existingByEmail.id
      );
      return { ...existingByEmail, role: 'admin', updated_at: now };
    }
    return existingByEmail;
  }

  const assignedRole: 'consumer' | 'admin' = isBootstrappedAdmin ? 'admin' : 'consumer';
  const safeName = (displayName || normalizedEmail.split('@')[0] || 'Member').trim().slice(0, 100);

  db.prepare(
    `INSERT INTO users (id, email, password_hash, display_name, role, subscription_status, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?, 'inactive', ?, ?)`
  ).run(uid, normalizedEmail, safeName, assignedRole, now, now);

  return db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as DbUserRow;
}

async function resolveUserFromToken(token: string): Promise<DbUserRow | null> {
  // 1. Try server-signed HS256 JWT first (email/password accounts)
  try {
    const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as Partial<SessionJwtPayload>;
    if (decoded && decoded.typ === 'session' && typeof decoded.sub === 'string') {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(decoded.sub) as
        | DbUserRow
        | undefined;
      if (user) return user;
    }
  } catch {
    // Fall through to Firebase ID token verification
  }

  // 2. Try Firebase ID token verification (NO IAM required!)
  if (firebaseAdminAuth) {
    try {
      const decoded = await firebaseAdminAuth.verifyIdToken(token);
      if (decoded.uid && decoded.email) {
        return getOrSyncFirebaseUser(
          decoded.uid,
          decoded.email,
          decoded.name || decoded.email.split('@')[0] || 'Member',
          Boolean(decoded.email_verified)
        );
      }
    } catch {
      return null;
    }
  }

  return null;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 10 && token.length < 4096 ? token : null;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const user = await resolveUserFromToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return;
  }

  req.user = user;
  next();
}

export function requireRole(...allowedRoles: Array<'consumer' | 'partner' | 'admin'>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Forbidden. Required role: ${allowedRoles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

export function createUserId(): string {
  return `usr_${crypto.randomBytes(12).toString('hex')}`;
}
