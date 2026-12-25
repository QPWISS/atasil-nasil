import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { useSupportWhatsapp } from '@/features/auth/useSupportWhatsapp';
import { sb, errMsg } from '@/lib/api';
import { isValidPhone, normalizePhone } from '@/lib/format';
import { homeRouteFor } from '@/lib/roles';
import { DeliveryRiderSvg } from '@/components/DeliveryRiderSvg';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

function EyeIcon({ open }: { open: boolean }) {
  return open ? (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ) : (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.8 21.8 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

export function LoginPage() {
  const { loading, session, account, signIn } = useAuth();
  const navigate = useNavigate();
  const whatsapp = useSupportWhatsapp();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // نافذة «نسيت كلمة السر؟» مع تعيين كلمة سر جديدة بعد إذن الإدارة
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetPhone, setResetPhone] = useState('');
  const [resetPw, setResetPw] = useState('');
  const [resetPw2, setResetPw2] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');

  const [animReady, setAnimReady] = useState<boolean>(
    () => typeof document === 'undefined' || !document.documentElement.classList.contains('splash-active'),
  );

  useEffect(() => {
    if (animReady) return;
    const onDone = () => setAnimReady(true);
    window.addEventListener('atasil:splash-done', onDone);
    const fallback = window.setTimeout(() => setAnimReady(true), 3800);
    return () => {
      window.removeEventListener('atasil:splash-done', onDone);
      window.clearTimeout(fallback);
    };
  }, [animReady]);

  if (!loading && session && account) {
    return <Navigate to={homeRouteFor(account.roles)} replace />;
  }

  const normalizedPhone = normalizePhone(phone);
  const showPhoneError =
    (phone.trim().length > 0 && !isValidPhone(normalizedPhone)) ||
    (submitted && !isValidPhone(normalizedPhone));
  const showPasswordError =
    (password.length > 0 && password.length < 6) || (submitted && password.length < 6);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!isValidPhone(normalizedPhone) || password.length < 6) {
      return;
    }
    setBusy(true);
    setError(null);
    const err = await signIn(phone, password);
    setBusy(false);
    if (err) setError(err);
    else navigate('/account', { replace: true });
  }

  async function submitNewPassword(e: FormEvent) {
    e.preventDefault();
    setResetError('');
    setResetSuccess('');
    const cleanPhone = normalizePhone(resetPhone);
    if (!isValidPhone(cleanPhone)) {
      setResetError('أدخل رقم هاتف صحيحاً.');
      return;
    }
    if (resetPw.length < 6) {
      setResetError('كلمة السر الجديدة يجب أن تكون 6 أحرف أو أرقام على الأقل.');
      return;
    }
    if (resetPw !== resetPw2) {
      setResetError('كلمتا السر غير متطابقتين.');
      return;
    }
    setResetBusy(true);
    try {
      const { error: rpcErr } = await sb().rpc('complete_password_reset_by_phone', {
        p_phone: cleanPhone,
        p_new_password: resetPw,
      });
      if (rpcErr) throw rpcErr;
      setResetSuccess('تم تعيين كلمة السر الجديدة بنجاح ✅ جارٍ تسجيل الدخول…');
      const signInErr = await signIn(resetPhone, resetPw);
      if (signInErr) {
        setPhone(resetPhone);
        setPassword('');
        setForgotOpen(false);
        setError('تم تحديث كلمة السر بنجاح. أدخلها الآن لتسجيل الدخول.');
      } else {
        navigate('/account', { replace: true });
      }
    } catch (err) {
      setResetError(errMsg(err));
    } finally {
      setResetBusy(false);
    }
  }

  const waResetPhone = (resetPhone || phone).trim();
  const forgotText = encodeURIComponent(
    `مرحباً، نسيت كلمة السر لحسابي في تطبيق اتصل نصل وأرجو تفعيل إذن إعادة التعيين.\nرقمي: ${waResetPhone}`,
  );

  return (
    <div className={animReady ? 'auth-screen auth-screen--enter' : 'auth-screen auth-screen--wait'}>
      <header className="auth-curved-hero">
        <div className="auth-curved-hero__copy">
          <div className="auth-curved-hero__badge">
            <img src="/icon-192.png" alt="" width={28} height={28} className="auth-curved-hero__icon" />
            <span>اتصل نصل</span>
          </div>
          <h1 className="auth-curved-hero__title">
            اتصل نصل<span className="auth-curved-hero__dot">.</span>
          </h1>
          <p className="auth-curved-hero__sub">
            أهلاً بك، كل ما تحتاجه يصلك لبابك بأسرع وقت
          </p>
        </div>

        <div className="auth-curved-hero__art">
          <DeliveryRiderSvg variant="wave" className="auth-curved-hero__svg" />
        </div>
      </header>

      <div className="auth-body">
        <div className="auth-stagger auth-stagger--1">
          <div className="auth-switch-tabs">
            <Link to="/login" className="auth-switch-tab auth-switch-tab--active">
              دخول
            </Link>
            <Link to="/register" className="auth-switch-tab">
              حساب جديد
            </Link>
          </div>
        </div>

        <h2 className="auth-welcome-heading auth-stagger auth-stagger--2">أهلاً بعودتك</h2>

        <form onSubmit={onSubmit} className="auth-form" noValidate>
          <div className="auth-stagger auth-stagger--3">
            <div className={showPhoneError ? 'auth-field auth-field--error' : 'auth-field'}>
              <span className="auth-field__icon" aria-hidden="true">📱</span>
              <input
                className="auth-field__input auth-ltr"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                placeholder="رقم الواتساب / الهاتف"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (error) setError(null);
                }}
                required
              />
            </div>
            {showPhoneError && (
              <p className="auth-field__hint" role="alert">
                رقم الهاتف غير مكتمل — أدخل 9 أرقام على الأقل
              </p>
            )}
          </div>

          <div className="auth-stagger auth-stagger--4">
            <div className={showPasswordError ? 'auth-field auth-field--error' : 'auth-field'}>
              <span className="auth-field__icon" aria-hidden="true">🔒</span>
              <input
                className="auth-field__input auth-ltr"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="كلمة السر"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                required
              />
              <button
                type="button"
                className="auth-field__eye"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
              >
                <EyeIcon open={showPw} />
              </button>
            </div>
            {showPasswordError && (
              <p className="auth-field__hint" role="alert">
                أدخل 6 أحرف أو أرقام على الأقل
              </p>
            )}
          </div>

          <div className="auth-meta-row auth-stagger auth-stagger--5">
            <label className="auth-remember">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              <span>أبقني مسجّلاً</span>
            </label>

            <button
              type="button"
              className="auth-forgot-link"
              style={{ background: 'none', border: 0, padding: 0, fontFamily: 'inherit', cursor: 'pointer' }}
              onClick={() => {
                setResetPhone(phone);
                setResetPw('');
                setResetPw2('');
                setResetError('');
                setResetSuccess('');
                setForgotOpen(true);
              }}
            >
              نسيت كلمة السر؟
            </button>
          </div>

          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}

          <div className="auth-stagger auth-stagger--6">
            <button className="auth-cta-btn" type="submit" disabled={busy}>
              {busy ? <span className="auth-btn-spinner" aria-label="جارٍ الدخول" /> : 'تسجيل الدخول'}
            </button>
          </div>
        </form>

        <div className="auth-divider auth-stagger auth-stagger--7">
          <span>أو المتابعة كزائر</span>
        </div>

        <div className="auth-stagger auth-stagger--7">
          <Link to="/" className="auth-guest-btn">
            🛍️ تصفّح المتاجر كزائر
          </Link>
        </div>

        <p className="auth-bottom-note auth-stagger auth-stagger--8">
          ليس لديك حساب؟{' '}
          <Link to="/register" className="auth-link">
            إنشاء حساب جديد
          </Link>
        </p>
      </div>

      {/* نافذة استعادة كلمة السر (التواصل مع الإدارة ثم تعيين كلمة سر جديدة) */}
      {forgotOpen && (
        <div className="sheet-backdrop" onClick={() => setForgotOpen(false)}>
          <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
            <h3 className="auth-title" style={{ margin: '0 0 8px' }}>
              🔐 استعادة كلمة السر
            </h3>

            <div className="admin-list-card" style={{ marginBottom: 12, padding: '10px 12px' }}>
              <strong style={{ fontSize: 13.5, color: 'var(--primary)', display: 'block', marginBottom: 4 }}>
                1️⃣ أرسل رقمك للإدارة لتفعيل إعادة التعيين:
              </strong>
              {whatsapp ? (
                <a
                  className="pill-btn btn-sm"
                  style={{ display: 'inline-block', textDecoration: 'none' }}
                  href={`https://wa.me/${whatsapp}?text=${forgotText}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  💬 تواصل مع الإدارة عبر واتساب
                </a>
              ) : (
                <span className="auth-muted" style={{ fontSize: 12.5 }}>
                  تواصل مع إدارة التطبيق وأرسل رقمك لتفعيل الإذن.
                </span>
              )}
            </div>

            <form className="auth-form" onSubmit={(e) => void submitNewPassword(e)}>
              <strong style={{ fontSize: 13.5, color: 'var(--primary)' }}>
                2️⃣ بعد موافقة الإدارة، اختر كلمة سر جديدة:
              </strong>

              <input
                className="auth-input auth-ltr"
                style={{ background: '#ffffff' }}
                type="tel"
                inputMode="numeric"
                placeholder="رقم الهاتف المسجّل (09xxxxxxxx)"
                value={resetPhone}
                onChange={(e) => setResetPhone(e.target.value)}
                required
              />

              <div className="auth-field" style={{ background: '#ffffff' }}>
                <span className="auth-field__icon" aria-hidden="true">🔒</span>
                <input
                  className="auth-field__input auth-ltr"
                  type={showResetPw ? 'text' : 'password'}
                  placeholder="كلمة السر الجديدة (6 خانات على الأقل)"
                  value={resetPw}
                  onChange={(e) => setResetPw(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="auth-field__eye"
                  onClick={() => setShowResetPw((v) => !v)}
                  aria-label={showResetPw ? 'إخفاء' : 'إظهار'}
                >
                  <EyeIcon open={showResetPw} />
                </button>
              </div>

              <input
                className="auth-input auth-ltr"
                style={{ background: '#ffffff' }}
                type={showResetPw ? 'text' : 'password'}
                placeholder="تأكيد كلمة السر الجديدة"
                value={resetPw2}
                onChange={(e) => setResetPw2(e.target.value)}
                required
              />

              {resetError && <p className="auth-error" role="alert">{resetError}</p>}
              {resetSuccess && (
                <p style={{ margin: 0, color: '#15803d', fontWeight: 700, fontSize: 13.5 }}>
                  {resetSuccess}
                </p>
              )}

              <div className="row">
                <button
                  type="submit"
                  className="sky-pill-btn"
                  style={{ flex: 1, padding: '11px 14px' }}
                  disabled={resetBusy}
                >
                  {resetBusy ? 'جارٍ الحفظ…' : '✅ حفظ والدخول'}
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => setForgotOpen(false)}
                >
                  إغلاق
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
