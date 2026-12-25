/**
 * قراءة متغيرات البيئة والتحقق منها. كل متغيرات VITE_ عامة بطبيعتها (تظهر في الصفحة)،
 * ولذلك لا نضع فيها أسراراً. الأسرار الحقيقية تبقى في Supabase Edge Functions Secrets.
 */
export type AppEnvName = 'development' | 'staging' | 'production';

export interface AppEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  vapidPublicKey: string;
  appEnv: AppEnvName;
}

export type EnvResult = { ok: true; env: AppEnv } | { ok: false; errors: string[] };

const ENV_NAMES: readonly string[] = ['development', 'staging', 'production'];

export function readEnv(raw: Record<string, unknown>): EnvResult {
  const errors: string[] = [];
  const str = (k: string): string => {
    const v = raw[k];
    return typeof v === 'string' ? v.trim() : '';
  };

  const url = str('VITE_SUPABASE_URL');
  const key = str('VITE_SUPABASE_ANON_KEY');
  const envName = str('VITE_APP_ENV') || 'development';

  if (!url) {
    errors.push('VITE_SUPABASE_URL غير موجود');
  } else {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' && u.hostname !== 'localhost') {
        errors.push('VITE_SUPABASE_URL يجب أن يبدأ بـ https');
      }
    } catch {
      errors.push('VITE_SUPABASE_URL ليس رابطاً صحيحاً');
    }
  }
  if (key.length < 20) errors.push('VITE_SUPABASE_ANON_KEY غير موجود أو قصير جداً');
  if (!ENV_NAMES.includes(envName)) {
    errors.push('VITE_APP_ENV يجب أن يكون development أو staging أو production');
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    env: {
      supabaseUrl: url.replace(/\/+$/, ''),
      supabaseAnonKey: key,
      vapidPublicKey: str('VITE_VAPID_PUBLIC_KEY'),
      appEnv: envName as AppEnvName,
    },
  };
}

let cached: EnvResult | null = null;

export function loadEnv(): EnvResult {
  if (!cached) cached = readEnv(import.meta.env as unknown as Record<string, unknown>);
  return cached;
}

export function requireEnv(): AppEnv {
  const r = loadEnv();
  if (!r.ok) throw new Error('Invalid environment: ' + r.errors.join('; '));
  return r.env;
}
