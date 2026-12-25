import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { useAction, useLoad } from '@/lib/useLoad';
import { fmtTime } from '@/lib/money';
import { ErrorBox, Loading } from '@/components/common';

interface BroadcastRow {
  id: string;
  target_audience: 'all' | 'customer' | 'driver' | 'store_manager';
  kind: 'general' | 'app_update';
  title: string;
  body: string;
  created_at: string;
}

const AUDIENCE_AR: Record<string, string> = {
  all: 'الجميع',
  customer: 'الزبائن فقط',
  driver: 'السائقون فقط',
  store_manager: 'مدراء المتاجر فقط',
};

export function AdminBroadcasts() {
  const { account } = useAuth();
  const actorName = account?.fullName || account?.phone || 'مدير النظام';
  const [audience, setAudience] = useState<'all' | 'customer' | 'driver' | 'store_manager'>('all');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sentMsg, setSentMsg] = useState('');
  const act = useAction();

  const q = useLoad(
    async () =>
      rows<BroadcastRow>(
        await sb()
          .from('app_broadcasts')
          .select('id, target_audience, kind, title, body, created_at')
          .order('created_at', { ascending: false })
          .limit(15),
      ),
    [],
  );

  async function sendGeneral(e: FormEvent) {
    e.preventDefault();
    setSentMsg('');
    const ok = await act.run(async () => {
      if (!title.trim()) throw new Error('اكتب عنوان الإشعار.');
      if (!body.trim()) throw new Error('اكتب نص الإشعار.');
      const { error } = await sb().from('app_broadcasts').insert({
        target_audience: audience,
        kind: 'general',
        title: title.trim(),
        body: body.trim(),
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'send_broadcast',
        entityType: 'app_broadcasts',
        details: { audience, title: title.trim() },
      });
      setTitle('');
      setBody('');
      setSentMsg('تم إرسال الإشعار للمستخدمين المتصلين ✓');
    });
    if (ok) await q.reload();
  }

  async function sendUpdateNotice() {
    setSentMsg('');
    if (!window.confirm('إرسال إشعار بوجود تحديث جديد لكل المستخدمين؟')) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('app_broadcasts').insert({
        target_audience: 'all',
        kind: 'app_update',
        title: 'تحديث جديد لتطبيق اتصل نصل',
        body: 'يتوفر تحديث جديد للتطبيق. يرجى الضغط على «تحديث الآن» أو إعادة فتح التطبيق.',
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'send_update_notice',
        entityType: 'app_broadcasts',
        details: { kind: 'app_update' },
      });
      setSentMsg('تم إرسال إشعار التحديث للجميع ✓');
    });
    if (ok) await q.reload();
  }

  async function removeBroadcast(id: string) {
    const ok = await act.run(async () => {
      const { error } = await sb().from('app_broadcasts').delete().eq('id', id);
      if (error) throw error;
    });
    if (ok) await q.reload();
  }

  return (
    <div className="page">
      <form
        className="admin-list-card auth-form"
        onSubmit={(e) => void sendGeneral(e)}
      >
        <p className="auth-muted" style={{ margin: 0 }}>
          يصل الإشعار إلى شاشة كل من يستخدم التطبيق أو فعّل الإشعارات.
        </p>

        <label className="auth-label" style={{ margin: 0 }}>
          إلى من؟
          <select
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            value={audience}
            onChange={(e) =>
              setAudience(e.target.value as 'all' | 'customer' | 'driver' | 'store_manager')
            }
          >
            <option value="all">الجميع</option>
            <option value="customer">الزبائن فقط</option>
            <option value="driver">السائقون فقط</option>
            <option value="store_manager">مدراء المتاجر فقط</option>
          </select>
        </label>

        <input
          className="auth-input"
          style={{ background: '#f5f5dc' }}
          placeholder="عنوان الإشعار"
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <textarea
          className="auth-input"
          style={{ background: '#f5f5dc' }}
          rows={4}
          placeholder="نص الإشعار"
          maxLength={500}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />

        <ErrorBox message={act.error} />
        {sentMsg && <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>{sentMsg}</p>}

        <button
          type="submit"
          className="sky-pill-btn"
          style={{ width: '100%', padding: '12px 16px', fontSize: 16 }}
          disabled={act.busy}
        >
          {act.busy ? 'جارٍ الإرسال…' : '📣 إرسال الآن'}
        </button>
      </form>

      <section className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 16, color: 'var(--primary)' }}>🔄 تحديث جديد للتطبيق</strong>
        <p className="auth-muted" style={{ margin: 0 }}>
          يخبر الجميع أن هناك تحديثاً، ويطلب منهم إعادة فتح التطبيق.
        </p>
        <button
          type="button"
          className="pill-btn"
          style={{ width: '100%', padding: '11px 14px' }}
          disabled={act.busy}
          onClick={() => void sendUpdateNotice()}
        >
          إرسال إشعار التحديث
        </button>
      </section>

      {q.loading && <Loading />}
      {(q.data ?? []).length > 0 && (
        <>
          <div className="sec-title">
            <span>آخر الإشعارات المرسلة</span>
          </div>
          {(q.data ?? []).map((b) => (
            <div key={b.id} className="admin-list-card">
              <div className="store-card__head">
                <strong>{b.kind === 'app_update' ? '🔄 ' : '📣 '}{b.title}</strong>
                <span className="badge badge--pending">{AUDIENCE_AR[b.target_audience] ?? b.target_audience}</span>
              </div>
              <small className="auth-muted">{fmtTime(b.created_at)}</small>
              {b.body && <p style={{ margin: '6px 0 8px', fontSize: 13 }}>{b.body}</p>}
              <button
                type="button"
                className="auth-btn auth-btn--ghost btn-sm"
                disabled={act.busy}
                onClick={() => void removeBroadcast(b.id)}
              >
                حذف من السجل
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
