import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireEnv } from './env';

let client: SupabaseClient | null = null;

/** وضع التجربة: افتح الموقع بالرابط ?test=1 ليكون لكل تبويب جلسته المستقلة. */
function isTestMode(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('test') === '1';
}

/** عميل Supabase الوحيد في التطبيق. لا يُنشأ إلا عند أول استخدام. */
export function getSupabase(): SupabaseClient {
  if (client) return client;
  const env = requireEnv();
  client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storage: isTestMode() ? window.sessionStorage : undefined,
    },
  });
  return client;
}
