import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import { isAppRole, type AppRole } from '@/lib/roles';
import { normalizePhone, phoneToEmail } from '@/lib/phone';

export type Account = {
  fullName: string;
  phone: string;
  blocked: boolean;
  mustChangePassword: boolean;
  roles: AppRole[];
};

type AuthState = {
  loading: boolean;
  session: Session | null;
  account: Account | null;
  /** كل الدوال ترجّع نص الخطأ بالعربي، أو null عند النجاح. */
  signIn: (phone: string, password: string) => Promise<string | null>;
  signUp: (name: string, phone: string, password: string) => Promise<string | null>;
  changePassword: (password: string) => Promise<string | null>;
  refreshAccount: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

function mapAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login')) return 'رقم الهاتف أو كلمة السر غير صحيحة.';
  if (m.includes('already registered') || m.includes('already been registered'))
    return 'هذا الرقم مسجّل مسبقاً. سجّل الدخول.';
  if (m.includes('password') && (m.includes('least') || m.includes('short') || m.includes('weak')))
    return 'كلمة السر قصيرة. استخدم 6 أحرف على الأقل.';
  if (m.includes('rate') || m.includes('too many'))
    return 'محاولات كثيرة. انتظر دقيقة وجرّب من جديد.';
  return `تعذّر إكمال الطلب: ${message}`;
}

async function fetchAccount(): Promise<Account | null> {
  const { data, error } = await getSupabase().rpc('my_account');
  if (error || !data) return null;
  const d = data as Record<string, unknown>;
  const rawRoles: unknown[] = Array.isArray(d.roles) ? d.roles : [];
  return {
    fullName: typeof d.full_name === 'string' ? d.full_name : '',
    phone: typeof d.phone === 'string' ? d.phone : '',
    blocked: d.blocked === true,
    mustChangePassword: d.must_change_password === true,
    roles: rawRoles.filter(isAppRole),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<Account | null>(null);

  const load = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) {
      setAccount(null);
      return;
    }
    const acc = await fetchAccount();
    if (acc?.blocked) {
      await getSupabase().auth.signOut();
      setSession(null);
      setAccount(null);
      return;
    }
    setAccount(acc);
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    let active = true;
    sb.auth
      .getSession()
      .then(({ data }) => load(data.session))
      .finally(() => {
        if (active) setLoading(false);
      });
    const { data: sub } = sb.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // تأجيل ضروري: لا نستدعي Supabase مباشرة داخل هذا الـ callback
        setTimeout(() => {
          void load(s);
        }, 0);
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [load]);

  const signIn = useCallback(async (phoneInput: string, password: string) => {
    const phone = normalizePhone(phoneInput);
    if (!phone) return 'رقم الهاتف غير صحيح. اكتبه مثل 0991234567';
    const { error } = await getSupabase().auth.signInWithPassword({
      email: phoneToEmail(phone),
      password,
    });
    if (error) return mapAuthError(error.message);
    const acc = await fetchAccount();
    if (acc?.blocked) {
      await getSupabase().auth.signOut();
      return 'هذا الحساب موقوف. تواصل مع الدعم.';
    }
    return null;
  }, []);

  const signUp = useCallback(async (name: string, phoneInput: string, password: string) => {
    const fullName = name.trim();
    if (fullName.length < 2) return 'اكتب اسمك الكامل.';
    const phone = normalizePhone(phoneInput);
    if (!phone) return 'رقم الهاتف غير صحيح. اكتبه مثل 0991234567';
    if (password.length < 6) return 'كلمة السر قصيرة. استخدم 6 أحرف على الأقل.';
    const { data, error } = await getSupabase().auth.signUp({
      email: phoneToEmail(phone),
      password,
      options: { data: { name: fullName, phone } },
    });
    if (error) return mapAuthError(error.message);
    if (!data.session) return 'تم إنشاء الحساب. سجّل الدخول الآن.';
    return null;
  }, []);

  const changePassword = useCallback(
    async (password: string) => {
      if (password.length < 6) return 'كلمة السر قصيرة. استخدم 6 أحرف على الأقل.';
      const sb = getSupabase();
      const { error } = await sb.auth.updateUser({ password });
      if (error) return mapAuthError(error.message);
      const { error: rpcError } = await sb.rpc('clear_must_change_password');
      if (rpcError) return mapAuthError(rpcError.message);
      const { data } = await sb.auth.getSession();
      await load(data.session);
      return null;
    },
    [load],
  );

  const refreshAccount = useCallback(async () => {
    const { data } = await getSupabase().auth.getSession();
    await load(data.session);
  }, [load]);

  const signOut = useCallback(async () => {
    await getSupabase().auth.signOut();
  }, []);

  const value = useMemo<AuthState>(
    () => ({ loading, session, account, signIn, signUp, changePassword, refreshAccount, signOut }),
    [loading, session, account, signIn, signUp, changePassword, refreshAccount, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
