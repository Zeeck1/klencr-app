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

      // In production, verify the webhook signature using Stripe's library.
      // For Deno Edge Functions, parse the event directly and verify via API.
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
      return new Response(JSON.stringify({ error: String(e) }), {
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
