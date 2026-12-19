import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import type { Request } from 'express';

dotenv.config();

// Load Firebase projectId from firebase-applet-config.json (public identifier, zero IAM needed for verifyIdToken)
let firebaseProjectId = process.env.FIREBASE_PROJECT_ID || '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
      firebaseProjectId = parsed.projectId;
    }
  }
} catch {
  // Optional config
}

const rawPort = Number.parseInt(process.env.PORT || '3000', 10);

export const config = {
  port: Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  appUrl: (process.env.APP_URL || '').replace(/\/+$/, ''),
  sqlitePath: process.env.SQLITE_DB_PATH || process.env.DATABASE_URL || './data/tablepass.sqlite',
  // Server-side JWT signing secret with cryptographic ephemeral fallback when unset in dev/preview
  jwtSecret:
    process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
      ? process.env.JWT_SECRET.trim()
      : crypto.randomBytes(32).toString('hex'),
  adminEmail: (process.env.ADMIN_EMAIL || 'falcon.guy.77@gmail.com').trim().toLowerCase(),
  firebaseProjectId,
  stripeSecretKey: (process.env.STRIPE_SECRET_KEY || '').trim(),
  stripeWebhookSecret: (process.env.STRIPE_WEBHOOK_SECRET || '').trim(),
  stripePriceIdMonthly: (process.env.STRIPE_PRICE_ID_MONTHLY || '').trim(),
  stripePriceIdAnnual: (process.env.STRIPE_PRICE_ID_ANNUAL || '').trim(),
};

export function isStripeConfigured(): boolean {
  return Boolean(
    config.stripeSecretKey &&
      (config.stripePriceIdMonthly || config.stripePriceIdAnnual)
  );
}

export function resolveSafeAppUrl(req: Request): string {
  if (config.appUrl && /^https?:\/\//i.test(config.appUrl)) {
    return config.appUrl;
  }
  const protoHeader = req.get('x-forwarded-proto');
  const protocol = protoHeader ? protoHeader.split(',')[0].trim() : req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${config.port}`;
  return `${protocol}://${host}`.replace(/\/+$/, '');
}
