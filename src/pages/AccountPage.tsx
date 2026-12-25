import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows } from '@/lib/api';
import { hasRole, isAdmin, isSuperAdmin, type AppRole } from '@/lib/roles';
import { useAction, useLoad } from '@/lib/useLoad';
import { fmtTime } from '@/lib/money';
import { ErrorBox } from '@/components/common';
import { InstallAppCard } from '@/components/InstallAppCard';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

const ROLE_LABELS: Record<AppRole, string> = {
  customer: 'زبون',
  driver: 'سائق',
  store_manager: 'مدير متجر',
  admin: 'مدير',
  super_admin: 'المدير العام',
};

interface MyTicket {
  id: string;
  subject: string;
  message: string;
  status: string;
  admin_reply: string | null;
  created_at: string;
}

export function AccountPage() {
  const { session, account, refreshAccount, signOut } = useAuth();
  const uid = session?.user.id ?? '';
  const navigate = useNavigate();
  const [showSupport, setShowSupport] = useState(false);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const act = useAction();

  const [editingName, setEditingName] = useState(false);
  const [nextName, setNextName] = useState('');
  const [nameSaved, setNameSaved] = useState(false);
  const nameAct = useAction();

  const roles = account?.roles ?? [];
  const superAdmin = isSuperAdmin(roles);
  const admin = isAdmin(roles);
  const driver = hasRole(roles, 'driver');
  const storeManager = hasRole(roles, 'store_manager');
  const driverOnly = !admin && driver;

  const myTickets = useLoad(
    async () => {
      if (!uid || driverOnly) return [];
      return rows<MyTicket>(
        await sb()
          .from('tickets')
          .select('id, subject, message, status, admin_reply, created_at')
          .eq('user_id', uid)
          .order('created_at', { ascending: false })
          .limit(20),
      );
    },
    [uid, driverOnly],
  );

  async function onSignOut() {
    await signOut();
    navigate('/login', { replace: true });
  }

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setNameSaved(false);
    const clean = nextName.trim();
    const ok = await nameAct.run(async () => {
      if (clean.length < 2) throw new Error('اكتب اسماً من حرفين على الأقل.');
      const { error } = await sb().from('profiles').update({ full_name: clean }).eq('id', uid);
      if (error) throw error;
      await refreshAccount();
    });
    if (ok) {
      setEditingName(false);
      setNameSaved(true);
    }
  }

  async function sendTicket(e: FormEvent) {
    e.preventDefault();
    setSent(false);
    const ok = await act.run(async () => {
      if (!subject.trim() || !message.trim()) {
        throw new Error('اكتب عنوان الشكوى وتفاصيلها.');
      }
      const { error } = await sb().from('tickets').insert({
        user_name: account?.fullName || '',
        user_phone: account?.phone || '',
        subject: subject.trim(),
        message: message.trim(),
      });
      if (error) throw error;
      setSubject('');
      setMessage('');
      setSent(true);
    });
    if (ok) await myTickets.reload();
  }

  const displayRoles: AppRole[] = superAdmin
    ? ['super_admin']
    : driverOnly
      ? ['driver']
      : roles;
  const initial = (account?.fullName?.trim() || 'م').charAt(0);

  return (
    <div className="page">
      {/* بطاقة الملف الشخصي */}
      <section className="account-hero-card">
        <div className="account-avatar" aria-hidden="true">
          {initial}
        </div>
        <div className="account-hero-info">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong className="account-hero-name">{account?.fullName || 'مستخدم اتصل نصل'}</strong>
            {!editingName && (
              <button
                type="button"
                className="account-edit-btn"
                onClick={() => {
                  setNextName(account?.fullName || '');
                  setNameSaved(false);
                  setEditingName(true);
                }}
              >
                ✏️ تعديل
              </button>
            )}
          </div>
          <div className="account-hero-phone auth-ltr">{account?.phone || '—'}</div>
          <span className="account-role-pill">
            {displayRoles.length ? displayRoles.map((r) => ROLE_LABELS[r]).join(' · ') : 'زبون'}
          </span>
        </div>
      </section>

      {editingName && (
        <form className="admin-list-card auth-form" onSubmit={(e) => void saveName(e)}>
          <strong style={{ color: 'var(--primary)' }}>تعديل الاسم</strong>
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="الاسم الكامل"
            maxLength={80}
            value={nextName}
            onChange={(e) => setNextName(e.target.value)}
          />
          <ErrorBox message={nameAct.error} />
          <div className="row">
            <button type="submit" className="sky-pill-btn" style={{ flex: 1 }} disabled={nameAct.busy}>
              {nameAct.busy ? 'جارٍ الحفظ…' : 'حفظ الاسم'}
            </button>
            <button type="button" className="pill-btn" onClick={() => setEditingName(false)}>
              إلغاء
            </button>
          </div>
        </form>
      )}
      {nameSaved && (
        <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>
          تم تحديث الاسم بنجاح ✓
        </p>
      )}

      <InstallAppCard />

      {/* قائمة الحساب المرتبة ببطاقات بيضاء */}
      <div className="more-list">
        {!driverOnly && (
          <>
            <Link to="/addresses" className="more-item-card" style={{ textDecoration: 'none' }}>
              <span className="more-item-card__icon" aria-hidden="true">📍</span>
              <div className="more-item-card__text">
                <strong>العنوان</strong>
                <span>تحديد موقعك على الخريطة أو كتابة العنوان</span>
              </div>
            </Link>

            <Link to="/orders" className="more-item-card" style={{ textDecoration: 'none' }}>
              <span className="more-item-card__icon" aria-hidden="true">🧾</span>
              <div className="more-item-card__text">
                <strong>طلباتي</strong>
                <span>متابعة الطلبات الحالية والسابقة</span>
              </div>
            </Link>

            <button
              type="button"
              className="more-item-card"
              onClick={() => setShowSupport((v) => !v)}
            >
              <span className="more-item-card__icon" aria-hidden="true">💬</span>
              <div className="more-item-card__text" style={{ flex: 1 }}>
                <strong>الشكاوى والدعم</strong>
                <span>تواصل مع الإدارة وتابع الردود</span>
              </div>
              <span style={{ color: 'var(--primary)', fontWeight: 800 }}>
                {showSupport ? '▲' : '▼'}
              </span>
            </button>
          </>
        )}

        {storeManager && (
          <Link to="/store" className="more-item-card" style={{ textDecoration: 'none' }}>
            <span className="more-item-card__icon" aria-hidden="true">🏪</span>
            <div className="more-item-card__text">
              <strong>لوحة المتجر</strong>
              <span>إدارة طلبات ومنتجات متجرك</span>
            </div>
          </Link>
        )}

        {!admin && driver && (
          <Link to="/driver" className="more-item-card" style={{ textDecoration: 'none' }}>
            <span className="more-item-card__icon" aria-hidden="true">🛵</span>
            <div className="more-item-card__text">
              <strong>لوحة السائق</strong>
              <span>متابعة التوصيل والوردية</span>
            </div>
          </Link>
        )}

        {admin && (
          <Link to="/admin" className="more-item-card" style={{ textDecoration: 'none' }}>
            <span className="more-item-card__icon" aria-hidden="true">👑</span>
            <div className="more-item-card__text">
              <strong>{superAdmin ? 'لوحة المدير العام' : 'لوحة الإدارة'}</strong>
              <span>العودة إلى مركز العمليات والإدارة</span>
            </div>
          </Link>
        )}

        <Link to="/change-password" className="more-item-card" style={{ textDecoration: 'none' }}>
          <span className="more-item-card__icon" aria-hidden="true">🔑</span>
          <div className="more-item-card__text">
            <strong>تغيير كلمة السر</strong>
            <span>تحديث كلمة المرور الخاصة بحسابك</span>
          </div>
        </Link>

        {/* حالة النظام: تظهر للمدير العام فقط */}
        {superAdmin && (
          <Link to="/status" className="more-item-card" style={{ textDecoration: 'none' }}>
            <span className="more-item-card__icon" aria-hidden="true">🩺</span>
            <div className="more-item-card__text">
              <strong>حالة النظام</strong>
              <span>فحص الاتصال والخدمات (للمدير العام فقط)</span>
            </div>
          </Link>
        )}
      </div>

      {!driverOnly && showSupport && (
        <section className="admin-list-card">
          <strong style={{ display: 'block', fontSize: 16, color: 'var(--primary)', marginBottom: 10 }}>
            💬 إرسال شكوى أو استفسار
          </strong>
          <form className="auth-form" onSubmit={(e) => void sendTicket(e)}>
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="عنوان الشكوى أو الاستفسار…"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
            <textarea
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              rows={3}
              placeholder="اكتب التفاصيل هنا…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <ErrorBox message={act.error} />
            {sent && <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>تم إرسال رسالتك للإدارة ✓</p>}
            <button type="submit" className="sky-pill-btn" disabled={act.busy}>
              إرسال
            </button>
          </form>

          {(myTickets.data ?? []).length > 0 && (
            <div style={{ marginTop: 14 }}>
              <strong style={{ display: 'block', marginBottom: 8, color: 'var(--primary)' }}>
                تذاكري السابقة
              </strong>
              {(myTickets.data ?? []).map((t) => (
                <div key={t.id} className="product product--col" style={{ marginBottom: 8 }}>
                  <div className="store-card__head">
                    <strong>{t.subject}</strong>
                    <span className={t.status === 'resolved' ? 'badge badge--ready' : 'badge badge--pending'}>
                      {t.status === 'resolved' ? 'تم الرد' : 'قيد المتابعة'}
                    </span>
                  </div>
                  <small className="auth-muted">{fmtTime(t.created_at)}</small>
                  <p style={{ margin: '4px 0' }}>{t.message}</p>
                  {t.admin_reply && (
                    <div
                      style={{
                        background: '#e2efff',
                        padding: '8px 10px',
                        borderRadius: 10,
                        fontSize: 13,
                      }}
                    >
                      <strong>رد الإدارة:</strong> {t.admin_reply}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <button
        type="button"
        className="danger-outline-btn"
        style={{ width: '100%', padding: '12px 16px', fontSize: 15 }}
        onClick={() => void onSignOut()}
      >
        تسجيل الخروج
      </button>
    </div>
  );
}
