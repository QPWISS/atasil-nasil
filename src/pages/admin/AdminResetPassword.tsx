import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { normalizePhone } from '@/lib/phone';
import { useAction } from '@/lib/useLoad';
import { ErrorBox } from '@/components/common';

interface ResetResult {
  ok?: boolean;
  full_name?: string;
  phone?: string;
  temp_password?: string;
  error?: string;
}

function toWa(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('09') && digits.length === 10) return `963${digits.slice(1)}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

export function AdminResetPassword() {
  const { account } = useAuth();
  const actorName = account?.fullName || account?.phone || 'مدير النظام';
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState<{
    fullName: string;
    phone: string;
    tempPassword: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const act = useAction();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setResult(null);
    setCopied(false);
    await act.run(async () => {
      const clean = normalizePhone(phone);
      if (!clean) throw new Error('اكتب رقم هاتف صحيح (مثال: 0991234567).');

      const { data, error } = await sb().functions.invoke('admin-reset-password', {
        body: { phone: clean },
      });

      if (error) {
        const msg = String(error.message || '');
        if (msg.includes('Failed to send') || msg.includes('404') || msg.includes('Not Found')) {
          throw new Error(
            'دالة إعادة تعيين كلمة السر (admin-reset-password) غير منشورة بعد في Supabase Edge Functions. انسخها من ملف supabase/functions/admin-reset-password/index.ts وانشرها في لوحة Supabase.',
          );
        }
        throw error;
      }

      const res = (data ?? {}) as ResetResult;
      if (res.error || !res.temp_password) {
        throw new Error(res.error || 'تعذّر إنشاء كلمة سر مؤقتة.');
      }

      await logAudit({
        actorName,
        action: 'reset_user_password',
        entityType: 'users',
        entityId: res.phone || clean,
        details: { user_name: res.full_name || '' },
      });

      setResult({
        fullName: res.full_name || 'المستخدم',
        phone: res.phone || clean,
        tempPassword: res.temp_password,
      });
    });
  }

  async function copyPassword() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.tempPassword);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const waLink = result
    ? `https://wa.me/${toWa(result.phone)}?text=${encodeURIComponent(
        `مرحباً ${result.fullName}،
تم إعادة تعيين كلمة السر لحسابك في تطبيق اتصل نصل.
كلمة السر المؤقتة: ${result.tempPassword}
سيطلب منك التطبيق تغييرها فور تسجيل الدخول.`,
      )}`
    : '';

  return (
    <div className="page">
      <form className="admin-list-card auth-form" onSubmit={(e) => void onSubmit(e)}>
        <p className="auth-muted" style={{ margin: 0, lineHeight: 1.7 }}>
          عندما ينسى مستخدم كلمة سره يراسلك على واتساب من رقمه. اكتب رقمه هنا لإنشاء كلمة سر مؤقتة
          وإرسالها له.
        </p>

        <input
          className="auth-input auth-ltr"
          style={{ background: '#f5f5dc' }}
          type="tel"
          inputMode="numeric"
          placeholder="رقم هاتف المستخدم"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />

        <ErrorBox message={act.error} />

        <button
          type="submit"
          className="sky-pill-btn"
          style={{ width: '100%', padding: '12px 16px', fontSize: 16 }}
          disabled={act.busy}
        >
          {act.busy ? 'جارٍ إعادة التعيين…' : 'بحث وإعادة تعيين'}
        </button>
      </form>

      {result && (
        <section className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="store-card__head">
            <strong>✅ تم إنشاء كلمة سر مؤقتة</strong>
            <span className="auth-ltr">{result.phone}</span>
          </div>
          <p className="auth-muted" style={{ margin: 0 }}>
            المستخدم: <strong>{result.fullName}</strong>
          </p>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 14px',
              background: '#f5f5dc',
              borderRadius: 12,
              border: '1.5px solid var(--line)',
            }}
          >
            <code className="auth-ltr" style={{ fontSize: 22, fontWeight: 800, letterSpacing: 2 }}>
              {result.tempPassword}
            </code>
            <button type="button" className="auth-btn btn-sm" onClick={() => void copyPassword()}>
              {copied ? 'تم النسخ ✓' : 'نسخ'}
            </button>
          </div>
          <a
            className="sky-pill-btn"
            style={{ textAlign: 'center', textDecoration: 'none', padding: '11px 16px' }}
            href={waLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            💬 إرسال كلمة السر عبر واتساب
          </a>
        </section>
      )}
    </div>
  );
}
