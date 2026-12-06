import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// The Supabase project that holds accounts (Google sign-in) and your data. Both values are safe to be public: what each
// person can read or change is decided by the rules in supabase/web.sql and supabase/setup.sql.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
export const cloudOn = () => !!(SUPABASE_URL && SUPABASE_KEY);

let client: SupabaseClient | null = null;
/** The browser's Supabase client (null when the site has no Supabase settings: then data stays in this browser). */
export function supabase(): SupabaseClient | null {
  if (!cloudOn() || typeof window === 'undefined') return null;
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}
