import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const STRIPE_SECRET_KEY = Deno.env.get('STRIPE_SECRET_KEY')!;
const STRIPE_WEBHOOK_SECRET = Deno.env.get('STRIPE_WEBHOOK_SECRET')!;
const STRIPE_PRICE_ID = Deno.env.get('STRIPE_PRICE_ID')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const APP_URL = Deno.env.get('APP_URL') ?? 'https://your-app.com';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const STRIPE_WEBHOOK_TOLERANCE_SEC = 300;

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** Verifies Stripe's `stripe-signature` header (HMAC-SHA256 + replay window) using Web Crypto. */
async function verifyStripeWebhookSignature(
  payload: string,
  sigHeader: string,
  secret: string,
): Promise<boolean> {
  if (!secret || !sigHeader) return false;
  const parts = sigHeader.split(',').map((p) => p.trim());
  let timestamp: number | null = null;
  const v1Sigs: string[] = [];

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    const v = part.slice(eqIdx + 1).trim();
    if (k === 't') {
      const parsed = Number(v);
      if (Number.isFinite(parsed)) timestamp = parsed;
    } else if (k === 'v1' && v) {
      v1Sigs.push(v.toLowerCase());
    }
  }

  if (timestamp == null || v1Sigs.length === 0) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestamp) > STRIPE_WEBHOOK_TOLERANCE_SEC) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signedPayload = `${timestamp}.${payload}`;
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedPayload));
  const expectedHex = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return v1Sigs.some((sig) => timingSafeEqualHex(sig, expectedHex));
}

async function stripeRequest(path: string, options: RequestInit = {}) {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...options.headers,
    },
  });
  return res.json();
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const url = new URL(req.url);

  // Handle Stripe webhook events (POST without auth header, with stripe-signature)
  const stripeSignature = req.headers.get('stripe-signature');
  if (stripeSignature) {
    try {
      const body = await req.text();
      const verified = await verifyStripeWebhookSignature(
        body,
        stripeSignature,
        STRIPE_WEBHOOK_SECRET ?? '',
      );
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const event = JSON.parse(body);

      switch (event.type) {
        case 'checkout.session.completed': {
          const session = event.data.object;
          const userId =
            session.metadata?.user_id ??
            session.client_reference_id ??
            null;
          if (userId) {
            const { error } = await supabaseAdmin
              .from('users')
              .update({ is_premium: true })
              .eq('id', userId);
            if (error) console.error('checkout.session.completed is_premium update:', error.message);
          } else {
            console.warn('checkout.session.completed: no user_id in metadata or client_reference_id');
          }
          break;
        }

        case 'customer.subscription.deleted':
        case 'customer.subscription.updated': {
          const subscription = event.data.object;
          const userId = subscription.metadata?.user_id ?? null;
          if (userId) {
            const isActive =
              subscription.status === 'active' ||
              subscription.status === 'trialing';

            const { error } = await supabaseAdmin
              .from('users')
              .update({ is_premium: isActive })
              .eq('id', userId);
            if (error) console.error('subscription is_premium update:', error.message);
          }
          break;
        }

        case 'invoice.payment_failed': {
          const invoice = event.data.object;
          const userId = invoice.metadata?.user_id;
          if (userId) {
            await supabaseAdmin.from('notifications').insert({
              user_id: userId,
              type: 'payment',
              message: 'Your subscription payment failed. Please update your payment method.',
            });
          }
          break;
        }
      }

      return new Response(JSON.stringify({ received: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    } catch (e) {
      console.error('stripe-webhook error:', String(e));
      return new Response(JSON.stringify({ error: 'Webhook processing failed' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  // Handle client requests (authenticated)
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(
      authHeader.replace('Bearer ', ''),
    );

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();

    if (body.action === 'create-checkout') {
      // Create Stripe Checkout session
      const params = new URLSearchParams({
        'payment_method_types[]': 'card',
        'mode': 'subscription',
        'line_items[0][price]': STRIPE_PRICE_ID,
        'line_items[0][quantity]': '1',
        'success_url': `${APP_URL}/payment-success`,
        'cancel_url': `${APP_URL}/payment-cancel`,
        'client_reference_id': user.id,
        'customer_email': user.email ?? '',
        'metadata[user_id]': user.id,
        'subscription_data[metadata][user_id]': user.id,
      });

      const session = await stripeRequest('/checkout/sessions', {
        method: 'POST',
        body: params.toString(),
      });

      return new Response(JSON.stringify({ url: session.url }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'get-status') {
      const { data: profile } = await supabaseAdmin
        .from('users')
        .select('is_premium')
        .eq('id', user.id)
        .single();

      return new Response(
        JSON.stringify({
          isPremium: profile?.is_premium ?? false,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    return new Response(JSON.stringify({ error: 'Unknown action' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
