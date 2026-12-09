import { supabase } from './supabase';

const STRIPE_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '';

export { STRIPE_PUBLISHABLE_KEY };

export async function createCheckoutSession(): Promise<{ url: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { data, error } = await supabase.functions.invoke('stripe-webhook', {
    body: { action: 'create-checkout', userId: session.user.id },
    headers: { Authorization: `Bearer ${session.access_token}` },
  });

  if (error) throw error;
  return data;
}

export async function getSubscriptionStatus(): Promise<{ isPremium: boolean; currentPeriodEnd?: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { data, error } = await supabase.functions.invoke('stripe-webhook', {
    body: { action: 'get-status', userId: session.user.id },
    headers: { Authorization: `Bearer ${session.access_token}` },
  });

  if (error) throw error;
  return data;
}
