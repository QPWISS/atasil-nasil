import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import '@/styles/auth.css';

export function ChangePasswordPage() {
  const { account, changePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError('كلمتا السر غير متطابقتين.');
      return;
    }
    setBusy(true);
    setError(null);
    const err = await changePassword(password);
    setBusy(false);
    if (err) setError(err);
    else navigate('/account', { replace: true });
  }

  return (
    <section className="auth-card">
      <h1 className="auth-title">تغيير كلمة السر</h1>
      {account?.mustChangePassword && (
        <p className="auth-muted">لازم تغيّر كلمة السر المؤقتة قبل ما تكمل.</p>
      )}
      <form onSubmit={onSubmit} className="auth-form">
        <label className="auth-label">
          كلمة السر الجديدة
          <input
            className="auth-input auth-ltr"
            type="password"
            autoComplete="new-password"
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <label className="auth-label">
          أعد كتابتها
          <input
            className="auth-input auth-ltr"
            type="password"
            autoComplete="new-password"
            minLength={6}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </label>
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        <button className="auth-btn" type="submit" disabled={busy}>
          {busy ? 'جارٍ الحفظ…' : 'حفظ'}
        </button>
      </form>
    </section>
  );
}
