import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { normalizePhone } from '@/lib/phone';
import { isSuperAdmin } from '@/lib/roles';
import { useAction, useLoad } from '@/lib/useLoad';
import { ErrorBox, Loading } from '@/components/common';

interface AdminRow {
  id: string;
  full_name: string;
  phone: string;
  is_super: boolean;
}

export function AdminManagers() {
  const { session, account } = useAuth();
  const myId = session?.user.id ?? '';
  const superAdmin = account ? isSuperAdmin(account.roles) : false;
  const actorName = account?.fullName || account?.phone || 'مدير النظام';
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState('');
  const act = useAction();

  const q = useLoad<AdminRow[]>(async () => {
    const { data, error } = await sb().rpc('admin_list_admins');
    if (error) throw error;
    return (data ?? []) as AdminRow[];
  }, []);

  async function grantAdmin(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    const ok = await act.run(async () => {
      const p = normalizePhone(phone);
      if (!p) throw new Error('رقم الهاتف غير صحيح (مثال: 0991234567).');
      const { error } = await sb().rpc('admin_set_role', {
        p_phone: p,
        p_role: 'admin',
        p_grant: true,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'grant_admin',
        entityType: 'users',
        entityId: p,
        details: { role: 'admin' },
      });
      setPhone('');
      setMsg('تم تعيين المدير بنجاح ✓');
    });
    if (ok) await q.reload();
  }

  async function revokeAdmin(row: AdminRow) {
    if (row.is_super || row.id === myId) return;
    if (!window.confirm(`إزالة صلاحية المدير من «${row.full_name || row.phone}»؟`)) return;
    setMsg('');
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('admin_set_role', {
        p_phone: row.phone,
        p_role: 'admin',
        p_grant: false,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'revoke_admin',
        entityType: 'users',
        entityId: row.phone,
        details: { user_name: row.full_name },
      });
    });
    if (ok) await q.reload();
  }

  return (
    <div className="page">
      <div className="sec-title" style={{ marginTop: 0 }}>
        <span>المدراء</span>
      </div>

      {q.loading && <Loading />}
      <ErrorBox message={q.error ?? act.error} />

      {(q.data ?? []).map((m) => {
        const isMe = m.id === myId;
        return (
          <div key={m.id} className="admin-list-card">
            <div className="store-card__head">
              <strong style={{ fontSize: 16, color: 'var(--primary)' }}>
                {m.is_super ? '👑 ' : ''}
                {m.full_name || 'مدير'}
                {isMe ? ' (أنت)' : ''}
              </strong>
              <span className="auth-ltr" style={{ fontSize: 14, color: '#4b5563' }}>
                {m.phone || '—'}
              </span>
            </div>
            {superAdmin && !m.is_super && !isMe && (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="danger-outline-btn"
                  disabled={act.busy}
                  onClick={() => void revokeAdmin(m)}
                >
                  إزالة الصلاحية
                </button>
              </div>
            )}
          </div>
        );
      })}

      {superAdmin && (
        <form className="admin-list-card auth-form" onSubmit={(e) => void grantAdmin(e)}>
          <p className="auth-muted" style={{ margin: 0 }}>
            يجب أن يكون المدير الجديد قد سجّل حساباً في التطبيق.
          </p>
          <input
            className="auth-input auth-ltr"
            style={{ background: '#f5f5dc' }}
            type="tel"
            inputMode="numeric"
            placeholder="رقم المدير الجديد"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          {msg && <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>{msg}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="sky-pill-btn" disabled={act.busy}>
              {act.busy ? 'جارٍ التعيين…' : 'تعيينه مديراً'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
