import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { fmtTime } from '@/lib/money';
import { normalizePhone } from '@/lib/phone';
import { isSuperAdmin } from '@/lib/roles';
import { useAction, useLoad } from '@/lib/useLoad';
import { ErrorBox, Loading } from '@/components/common';

interface UserRow {
  id: string;
  full_name: string;
  phone: string;
  blocked: boolean;
  created_at: string;
  roles: string[];
  reset_allowed: boolean;
}

interface ResetApprovalRow {
  user_id: string;
  full_name: string;
  phone: string;
  approved_at: string;
  expires_at: string;
}

const ROLE_AR: Record<string, string> = {
  super_admin: 'المدير العام',
  admin: 'مدير',
  store_manager: 'مدير متجر',
  driver: 'سائق',
  customer: 'زبون',
};

function waUrl(phone: string | null | undefined, text: string): string | null {
  if (!phone) return null;
  let d = phone.replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('09') && d.length === 10) d = `963${d.slice(1)}`;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

export function AdminUsers() {
  const { account } = useAuth();
  const superAdmin = account ? isSuperAdmin(account.roles) : false;
  const actorName = account?.fullName || account?.phone || 'إدارة';

  const [tab, setTab] = useState<'search' | 'reset'>('search');
  const [query, setQuery] = useState('');
  const [submittedQ, setSubmittedQ] = useState('');
  const [resetPhone, setResetPhone] = useState('');
  const [lastAllowed, setLastAllowed] = useState<{ full_name: string; phone: string } | null>(null);
  const [toast, setToast] = useState('');
  const act = useAction();

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const usersQ = useLoad<UserRow[]>(async () => {
    const { data, error } = await sb().rpc('admin_search_users', {
      p_query: submittedQ,
    });
    if (error) throw error;
    return (data ?? []) as UserRow[];
  }, [submittedQ]);

  const approvalsQ = useLoad<ResetApprovalRow[]>(async () => {
    const { data, error } = await sb().rpc('admin_list_password_reset_approvals');
    if (error) throw error;
    return (data ?? []) as ResetApprovalRow[];
  }, []);

  function onSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmittedQ(query.trim());
  }

  async function toggleBlock(u: UserRow) {
    const next = !u.blocked;
    const msg = next
      ? `حظر حساب «${u.full_name || u.phone}» ومنعه من الطلب؟`
      : `فك الحظر عن «${u.full_name || u.phone}»؟`;
    if (!window.confirm(msg)) return;

    const ok = await act.run(async () => {
      const { error } = await sb().rpc('admin_set_user_blocked', {
        p_user_id: u.id,
        p_blocked: next,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: next ? 'block_user' : 'unblock_user',
        entityType: 'profiles',
        entityId: u.id,
        details: { phone: u.phone, full_name: u.full_name, blocked: next },
      });
    });
    if (ok) {
      setToast(next ? 'تم حظر الحساب 🚫' : 'تم فك الحظر ✅');
      await usersQ.reload();
    }
  }

  async function allowResetForPhone(rawPhone: string) {
    setLastAllowed(null);
    const ok = await act.run(async () => {
      const clean = normalizePhone(rawPhone) || rawPhone.trim();
      if (!clean) throw new Error('أدخل رقم الهاتف أولاً.');
      const { data, error } = await sb().rpc('admin_allow_password_reset', {
        p_phone: clean,
        p_minutes: 60,
      });
      if (error) throw error;
      const res = data as { full_name?: string; phone?: string } | null;
      setLastAllowed({
        full_name: res?.full_name || '',
        phone: res?.phone || clean,
      });
      await logAudit({
        actorName,
        action: 'allow_password_reset',
        entityType: 'profiles',
        details: { phone: res?.phone || clean },
      });
    });
    if (ok) {
      setResetPhone('');
      setToast('تم السماح للمستخدم بتعيين كلمة سر جديدة لمدة ساعة ✅');
      await Promise.all([approvalsQ.reload(), usersQ.reload()]);
    }
  }

  async function revokeReset(userId: string) {
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('admin_revoke_password_reset', {
        p_user_id: userId,
      });
      if (error) throw error;
    });
    if (ok) {
      setToast('تم إلغاء إذن إعادة التعيين');
      await Promise.all([approvalsQ.reload(), usersQ.reload()]);
    }
  }

  return (
    <div className="page">
      {/* تبويبان واضحان: بحث المستخدمين والحظر | إعادة تعيين كلمة السر */}
      <div className="mare-tabs2">
        <button
          type="button"
          className={tab === 'search' ? 'mare-tabs2__btn mare-tabs2__btn--on' : 'mare-tabs2__btn'}
          onClick={() => setTab('search')}
        >
          👥 البحث والحظر
        </button>
        <button
          type="button"
          className={tab === 'reset' ? 'mare-tabs2__btn mare-tabs2__btn--on' : 'mare-tabs2__btn'}
          onClick={() => setTab('reset')}
        >
          🔐 إعادة تعيين كلمة سر
          {(approvalsQ.data ?? []).length > 0 ? ` (${(approvalsQ.data ?? []).length})` : ''}
        </button>
      </div>

      <ErrorBox message={act.error} />

      {tab === 'reset' ? (
        <>
          <form
            className="admin-list-card auth-form"
            onSubmit={(e) => {
              e.preventDefault();
              void allowResetForPhone(resetPhone);
            }}
          >
            <strong style={{ fontSize: 16, color: 'var(--primary)' }}>
              🔐 السماح لمستخدم بوضع كلمة سر جديدة
            </strong>
            <p className="auth-muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
              عندما يتواصل معك مستخدم عبر «نسيت كلمة السر؟» ويرسل رقمه، ضع رقمه هنا واضغط الزر ليتمكّن من وضع كلمة سر جديدة بنفسه والدخول لحسابه فوراً (صالح لمدة 60 دقيقة ولمرة واحدة).
            </p>
            <input
              className="auth-input auth-ltr"
              style={{ background: '#f5f5dc' }}
              type="tel"
              inputMode="numeric"
              placeholder="رقم هاتف المستخدم (09xxxxxxxx)"
              value={resetPhone}
              onChange={(e) => setResetPhone(e.target.value)}
              required
            />
            <button
              type="submit"
              className="sky-pill-btn"
              style={{ width: '100%', padding: '12px 16px', fontSize: 15.5 }}
              disabled={act.busy || !resetPhone.trim()}
            >
              {act.busy ? 'جارٍ التفعيل…' : '✅ السماح بتعيين كلمة سر جديدة'}
            </button>
          </form>

          {lastAllowed && (
            <section className="admin-list-card" style={{ borderInlineStart: '4px solid #16a34a' }}>
              <strong style={{ color: '#15803d', display: 'block', marginBottom: 4 }}>
                ✅ تم تفعيل الإذن لـ {lastAllowed.full_name || lastAllowed.phone}
              </strong>
              <p className="auth-muted" style={{ margin: '0 0 10px', fontSize: 13 }}>
                يمكنه الآن الدخول إلى التطبيق ← «نسيت كلمة السر؟» ← كتابة رقمه وكلمة السر الجديدة والدخول فوراً.
              </p>
              {waUrl(
                lastAllowed.phone,
                'مرحباً، تم تفعيل إذن إعادة تعيين كلمة السر لحسابك في تطبيق اتصل نصل ✅\nافتح التطبيق واضغط «نسيت كلمة السر؟» ثم أدخل رقمك وكلمة السر الجديدة التي تختارها.',
              ) && (
                <a
                  className="pill-btn btn-sm"
                  style={{ display: 'inline-block', textDecoration: 'none' }}
                  href={
                    waUrl(
                      lastAllowed.phone,
                      'مرحباً، تم تفعيل إذن إعادة تعيين كلمة السر لحسابك في تطبيق اتصل نصل ✅\nافتح التطبيق واضغط «نسيت كلمة السر؟» ثم أدخل رقمك وكلمة السر الجديدة التي تختارها.',
                    )!
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  💬 إرسال رسالة تأكيد له عبر واتساب
                </a>
              )}
            </section>
          )}

          <div className="sec-title">
            <span>الأذونات المفتوحة حالياً ({(approvalsQ.data ?? []).length})</span>
          </div>

          {approvalsQ.loading && <Loading />}
          <ErrorBox message={approvalsQ.error} />

          {(approvalsQ.data ?? []).length === 0 && !approvalsQ.loading ? (
            <div className="empty-box" style={{ textAlign: 'center' }}>
              لا توجد أذونات إعادة تعيين نشطة حالياً.
            </div>
          ) : (
            (approvalsQ.data ?? []).map((a) => (
              <div key={a.user_id} className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="store-card__head">
                  <div>
                    <strong style={{ color: 'var(--primary)', display: 'block' }}>
                      {a.full_name || 'مستخدم'}
                    </strong>
                    <span className="auth-muted auth-ltr" style={{ fontSize: 13 }}>{a.phone}</span>
                  </div>
                  <span className="badge badge--delivered">مسموح الآن</span>
                </div>
                <small className="auth-muted">ينتهي الإذن: {fmtTime(a.expires_at)}</small>
                <div className="row">
                  {waUrl(
                    a.phone,
                    'مرحباً، تم تفعيل إذن إعادة تعيين كلمة السر لحسابك في تطبيق اتصل نصل ✅\nافتح التطبيق واضغط «نسيت كلمة السر؟» واختر كلمة سر جديدة.',
                  ) && (
                    <a
                      className="pill-btn btn-sm"
                      style={{ textDecoration: 'none' }}
                      href={
                        waUrl(
                          a.phone,
                          'مرحباً، تم تفعيل إذن إعادة تعيين كلمة السر لحسابك في تطبيق اتصل نصل ✅\nافتح التطبيق واضغط «نسيت كلمة السر؟» واختر كلمة سر جديدة.',
                        )!
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      💬 واتساب
                    </a>
                  )}
                  <button
                    type="button"
                    className="danger-outline-btn btn-sm"
                    style={{ marginInlineStart: 'auto' }}
                    disabled={act.busy}
                    onClick={() => void revokeReset(a.user_id)}
                  >
                    إلغاء الإذن
                  </button>
                </div>
              </div>
            ))
          )}
        </>
      ) : (
        <>
          <form className="admin-list-card" style={{ display: 'flex', gap: 8 }} onSubmit={onSearchSubmit}>
            <input
              className="auth-input"
              style={{ flex: 1, background: '#f5f5dc' }}
              type="search"
              placeholder="ابحث بالاسم أو رقم الهاتف..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit" className="sky-pill-btn btn-sm">
              بحث
            </button>
          </form>

          {usersQ.loading && <Loading />}
          <ErrorBox message={usersQ.error} />

          {(usersQ.data ?? []).length === 0 && !usersQ.loading ? (
            <div className="empty-box" style={{ textAlign: 'center' }}>
              لا يوجد مستخدمون مطابقون للبحث.
            </div>
          ) : (
            (usersQ.data ?? []).map((u) => {
              const isSA = u.roles.includes('super_admin');
              const isAdm = u.roles.includes('admin');
              const canBlock = !isSA && (!isAdm || superAdmin);
              const rolesLabel =
                u.roles.length > 0
                  ? u.roles.map((r) => ROLE_AR[r] ?? r).join(' · ')
                  : 'زبون';

              return (
                <div key={u.id} className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="store-card__head">
                    <div>
                      <strong style={{ color: 'var(--primary)', fontSize: 15.5, display: 'block' }}>
                        {u.full_name || 'بدون اسم'}
                      </strong>
                      <span className="auth-muted auth-ltr" style={{ fontSize: 13 }}>{u.phone}</span>
                    </div>
                    <span className={u.blocked ? 'badge badge--cancelled' : 'badge badge--delivered'}>
                      {u.blocked ? 'محظور' : 'نشط'}
                    </span>
                  </div>

                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <span className="badge">{rolesLabel}</span>
                    {u.reset_allowed && (
                      <span className="badge badge--accepted">🔐 إذن كلمة سر مفتوح</span>
                    )}
                  </div>

                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    {(!isSA || superAdmin) && (
                      <button
                        type="button"
                        className="pill-btn btn-sm"
                        disabled={act.busy}
                        onClick={() => void allowResetForPhone(u.phone)}
                      >
                        🔐 إعادة تعيين كلمة سر
                      </button>
                    )}
                    {canBlock && (
                      <button
                        type="button"
                        className={u.blocked ? 'sky-pill-btn btn-sm' : 'danger-outline-btn btn-sm'}
                        style={{ marginInlineStart: 'auto' }}
                        disabled={act.busy}
                        onClick={() => void toggleBlock(u)}
                      >
                        {u.blocked ? 'فك الحظر' : '🚫 حظر'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </>
      )}

      {toast && <div className="mare-toast" role="status">{toast}</div>}
    </div>
  );
}
