import Stripe from 'stripe';
import { z } from 'zod';
import type { Request, Response } from 'express';
import { config, isStripeConfigured, resolveSafeAppUrl } from './env.ts';
import { db, type DbUserRow } from './db.ts';
import type { AuthenticatedRequest } from './auth.ts';

const stripe = config.stripeSecretKey
  ? new Stripe(config.stripeSecretKey)
  : null;

const CheckoutSchema = z.object({
  plan: z.enum(['monthly', 'annual']).default('monthly'),
});

// Server-side allowlist mapping plans strictly to environment Price IDs (never trust browser price IDs)
function resolveAllowedPriceId(plan: 'monthly' | 'annual'): string {
  if (plan === 'annual') return config.stripePriceIdAnnual;
  return config.stripePriceIdMonthly;
}

function extractPeriodEndIso(subscription: unknown): string | null {
  if (!subscription || typeof subscription !== 'object') return null;
  const sub = subscription as {
    current_period_end?: number;
    items?: { data?: Array<{ current_period_end?: number }> };
  };
  const unix = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  if (typeof unix === 'number' && Number.isFinite(unix)) {
    return new Date(unix * 1000).toISOString();
  }
  return null;
}

function extractStripeId(val: unknown): string | null {
  if (typeof val === 'string' && val.length > 0) return val;
  if (val && typeof val === 'object' && 'id' in val && typeof (val as { id: unknown }).id === 'string') {
    return (val as { id: string }).id;
  }
  return null;
}

export async function createCheckoutSession(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  if (!stripe || !isStripeConfigured()) {
    res.status(503).json({
      error:
        'Stripe billing is not configured yet. Set STRIPE_SECRET_KEY and STRIPE_PRICE_ID_MONTHLY/ANNUAL in your server .env file.',
    });
    return;
  }

  const parsed = CheckoutSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid subscription plan requested.' });
    return;
  }

  const priceId = resolveAllowedPriceId(parsed.data.plan);
  if (!priceId) {
    res.status(503).json({
      error: `Selected plan (${parsed.data.plan}) is not configured in server environment variables.`,
    });
    return;
  }

  const appUrl = resolveSafeAppUrl(req);
  try {
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      client_reference_id: req.user.id,
      metadata: {
        user_id: req.user.id,
        plan: parsed.data.plan,
      },
      subscription_data: {
        metadata: {
          user_id: req.user.id,
          plan: parsed.data.plan,
        },
      },
      success_url: `${appUrl}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/billing/cancel`,
      allow_promotion_codes: true,
    };

    if (req.user.stripe_customer_id) {
      sessionParams.customer = req.user.stripe_customer_id;
    } else {
      sessionParams.customer_email = req.user.email;
    }

    const session = await stripe.checkout.sessions.create(sessionParams);
    res.status(200).json({ url: session.url });
  } catch (err) {
    console.error('Stripe checkout session error:', err);
    res.status(500).json({ error: 'Unable to start Stripe Checkout session.' });
  }
}

export async function createPortalSession(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  if (!stripe) {
    res.status(503).json({
      error: 'Stripe billing is not configured on this server.',
    });
    return;
  }

  if (!req.user.stripe_customer_id) {
    res.status(400).json({
      error: 'No Stripe billing account found yet. Subscribe first to open the Customer Portal.',
    });
    return;
  }

  const appUrl = resolveSafeAppUrl(req);
  try {
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: req.user.stripe_customer_id,
      return_url: `${appUrl}/history`,
    });
    res.status(200).json({ url: portalSession.url });
  } catch (err) {
    console.error('Stripe portal session error:', err);
    res.status(500).json({ error: 'Unable to open Stripe Customer Portal.' });
  }
}

// Atomic webhook processing with stripe_events idempotency table
const applyStripeEventTx = db.transaction(
  (eventId: string, eventType: string, apply: () => void): { duplicate: boolean } => {
    const existing = db
      .prepare('SELECT event_id FROM stripe_events WHERE event_id = ?')
      .get(eventId);
    if (existing) {
      return { duplicate: true };
    }
    apply();
    db.prepare(
      'INSERT INTO stripe_events (event_id, type, processed_at) VALUES (?, ?, ?)'
    ).run(eventId, eventType, new Date().toISOString());
    return { duplicate: false };
  }
);

function findUserByCustomerOrMetadata(
  customerId: string | null,
  metadataUserId: string | null
): DbUserRow | undefined {
  if (metadataUserId) {
    const byId = db.prepare('SELECT * FROM users WHERE id = ?').get(metadataUserId) as
      | DbUserRow
      | undefined;
    if (byId) return byId;
  }
  if (customerId) {
    return db.prepare('SELECT * FROM users WHERE stripe_customer_id = ?').get(customerId) as
      | DbUserRow
      | undefined;
  }
  return undefined;
}

export async function handleStripeWebhook(req: Request, res: Response): Promise<void> {
  if (!stripe || !config.stripeWebhookSecret) {
    res.status(503).json({
      error: 'Stripe webhook secret is not configured on the server.',
    });
    return;
  }

  const signature = req.headers['stripe-signature'];
  if (!signature || typeof signature !== 'string') {
    res.status(400).json({ error: 'Missing Stripe-Signature header.' });
    return;
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, config.stripeWebhookSecret);
  } catch (err) {
    console.error('Stripe signature verification failed:', err);
    res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
    return;
  }

  try {
    const now = new Date().toISOString();

    // Pre-fetch subscription period end if needed BEFORE entering synchronous SQLite transaction
    let fetchedPeriodEnd: string | null = null;
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const subId = extractStripeId(session.subscription);
      if (subId) {
        try {
          const sub = await stripe.subscriptions.retrieve(subId);
          fetchedPeriodEnd = extractPeriodEndIso(sub);
        } catch {
          fetchedPeriodEnd = null;
        }
      }
    } else if (event.type === 'invoice.payment_succeeded') {
      const invoice = event.data.object as unknown as Record<string, unknown>;
      const parentSub = (invoice.parent as { subscription_details?: { subscription?: unknown } } | undefined)?.subscription_details?.subscription;
      const subId = extractStripeId(invoice.subscription ?? parentSub);
      if (subId) {
        try {
          const sub = await stripe.subscriptions.retrieve(subId);
          fetchedPeriodEnd = extractPeriodEndIso(sub);
        } catch {
          fetchedPeriodEnd = null;
        }
      }
    }

    const result = applyStripeEventTx(event.id, event.type, () => {
      switch (event.type) {
        case 'checkout.session.completed': {
          const session = event.data.object as Stripe.Checkout.Session;
          const customerId = extractStripeId(session.customer);
          const userId = session.client_reference_id || session.metadata?.user_id || null;
          const user = findUserByCustomerOrMetadata(customerId, userId);
          if (user) {
            db.prepare(
              `UPDATE users
               SET stripe_customer_id = COALESCE(?, stripe_customer_id),
                   subscription_status = 'active',
                   subscription_current_period_end = COALESCE(?, subscription_current_period_end),
                   updated_at = ?
               WHERE id = ?`
            ).run(customerId, fetchedPeriodEnd, now, user.id);
          }
          break;
        }

        case 'invoice.payment_succeeded': {
          const invoice = event.data.object as Stripe.Invoice;
          const customerId = extractStripeId(invoice.customer);
          const linePeriodEnd = invoice.lines?.data?.[0]?.period?.end
            ? new Date(invoice.lines.data[0].period.end * 1000).toISOString()
            : null;
          const periodEnd = fetchedPeriodEnd || linePeriodEnd;
          const user = findUserByCustomerOrMetadata(customerId, null);
          if (user) {
            db.prepare(
              `UPDATE users
               SET subscription_status = 'active',
                   subscription_current_period_end = COALESCE(?, subscription_current_period_end),
                   updated_at = ?
               WHERE id = ?`
            ).run(periodEnd, now, user.id);
          }
          break;
        }

        case 'invoice.payment_failed': {
          const invoice = event.data.object as Stripe.Invoice;
          const customerId = extractStripeId(invoice.customer);
          const user = findUserByCustomerOrMetadata(customerId, null);
          if (user) {
            db.prepare(
              `UPDATE users SET subscription_status = 'past_due', updated_at = ? WHERE id = ?`
            ).run(now, user.id);
          }
          break;
        }

        case 'customer.subscription.updated':
        case 'customer.subscription.deleted': {
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = extractStripeId(subscription.customer);
          const userId = subscription.metadata?.user_id || null;
          const status =
            event.type === 'customer.subscription.deleted' ? 'canceled' : subscription.status;
          const periodEnd = extractPeriodEndIso(subscription);
          const user = findUserByCustomerOrMetadata(customerId, userId);
          if (user) {
            db.prepare(
              `UPDATE users
               SET stripe_customer_id = COALESCE(?, stripe_customer_id),
                   subscription_status = ?,
                   subscription_current_period_end = COALESCE(?, subscription_current_period_end),
                   updated_at = ?
               WHERE id = ?`
            ).run(customerId, status, periodEnd, now, user.id);
          }
          break;
        }

        default:
          // Ignore unrelated Stripe events while still recording event_id for idempotency
          break;
      }
    });

    res.status(200).json({ received: true, duplicate: result.duplicate });
  } catch (err) {
    console.error('Error processing Stripe webhook:', err);
    res.status(500).json({ error: 'Webhook processing failed.' });
  }
}

export function getBillingConfigStatus() {
  return {
    configured: isStripeConfigured(),
    monthlyAvailable: Boolean(config.stripeSecretKey && config.stripePriceIdMonthly),
    annualAvailable: Boolean(config.stripeSecretKey && config.stripePriceIdAnnual),
  };
}
