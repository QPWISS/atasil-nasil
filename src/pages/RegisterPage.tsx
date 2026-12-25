import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { isValidPhone, normalizePhone } from '@/lib/format';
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

export function RegisterPage() {
  const { loading, session, signUp } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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

  if (!loading && session) return <Navigate to="/account" replace />;

  const normalizedPhone = normalizePhone(phone);
  const showNameError = (name.length > 0 && name.trim().length < 2) || (submitted && name.trim().length < 2);
  const showPhoneError =
    (phone.trim().length > 0 && !isValidPhone(normalizedPhone)) ||
    (submitted && !isValidPhone(normalizedPhone));
  const showPasswordError =
    (password.length > 0 && password.length < 6) || (submitted && password.length < 6);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (name.trim().length < 2 || !isValidPhone(normalizedPhone) || password.length < 6) {
      return;
    }
    setBusy(true);
    setError(null);
    const err = await signUp(name, phone, password);
    setBusy(false);
    if (err) setError(err);
    else navigate('/account', { replace: true });
  }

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
            أنشئ حسابك واطلب من متاجرك المفضلة بكل سهولة
          </p>
        </div>

        <div className="auth-curved-hero__art">
          <DeliveryRiderSvg variant="wave" className="auth-curved-hero__svg" />
        </div>
      </header>

      <div className="auth-body">
        <div className="auth-stagger auth-stagger--1">
          <div className="auth-switch-tabs">
            <Link to="/login" className="auth-switch-tab">
              دخول
            </Link>
            <Link to="/register" className="auth-switch-tab auth-switch-tab--active">
              حساب جديد
            </Link>
          </div>
        </div>

        <h2 className="auth-welcome-heading auth-stagger auth-stagger--2">إنشاء حساب جديد</h2>

        <form onSubmit={onSubmit} className="auth-form" noValidate>
          <div className="auth-stagger auth-stagger--3">
            <div className={showNameError ? 'auth-field auth-field--error' : 'auth-field'}>
              <span className="auth-field__icon" aria-hidden="true">👤</span>
              <input
                className="auth-field__input"
                type="text"
                autoComplete="name"
                placeholder="الاسم الكامل"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                required
              />
            </div>
            {showNameError && (
              <p className="auth-field__hint" role="alert">
                أدخل اسمك الكامل (حرفين على الأقل)
              </p>
            )}
          </div>

          <div className="auth-stagger auth-stagger--4">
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

          <div className="auth-stagger auth-stagger--5">
            <div className={showPasswordError ? 'auth-field auth-field--error' : 'auth-field'}>
              <span className="auth-field__icon" aria-hidden="true">🔒</span>
              <input
                className="auth-field__input auth-ltr"
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={6}
                placeholder="كلمة السر (6 أحرف أو أرقام على الأقل)"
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

          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}

          <div className="auth-stagger auth-stagger--6">
            <button className="auth-cta-btn" type="submit" disabled={busy}>
              {busy ? <span className="auth-btn-spinner" aria-label="جارٍ الإنشاء" /> : 'إنشاء الحساب'}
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
          لديك حساب بالفعل؟{' '}
          <Link to="/login" className="auth-link">
            تسجيل الدخول
          </Link>
        </p>
      </div>
    </div>
  );
}
