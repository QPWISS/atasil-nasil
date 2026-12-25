import { useState } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { useAction, useLoad } from '@/lib/useLoad';
import { fmtTime } from '@/lib/money';
import { ErrorBox, Loading } from '@/components/common';

interface TicketRow {
  id: string;
  user_name: string;
  user_phone: string;
  subject: string;
  message: string;
  status: string;
  admin_reply: string | null;
  created_at: string;
}

export function AdminTickets() {
  const { account } = useAuth();
  const actorName = account?.fullName || account?.phone || 'مدير النظام';
  const [replies, setReplies] = useState<Record<string, string>>({});
  const act = useAction();

  const q = useLoad(
    async () =>
      rows<TicketRow>(
        await sb().from('tickets').select('*').order('created_at', { ascending: false }).limit(100),
      ),
    [],
    15000,
  );

  async function replyTicket(t: TicketRow) {
    const replyText = (replies[t.id] ?? t.admin_reply ?? '').trim();
    const ok = await act.run(async () => {
      if (!replyText) throw new Error('اكتب رد الإدارة أولاً.');
      const { error } = await sb()
        .from('tickets')
        .update({
          admin_reply: replyText,
          status: 'resolved',
          updated_at: new Date().toISOString(),
        })
        .eq('id', t.id);
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'reply_ticket',
        entityType: 'tickets',
        entityId: t.id,
        details: { subject: t.subject, user_phone: t.user_phone },
      });
    });
    if (ok) await q.reload();
  }

  return (
    <section className="page">
      <div className="auth-card">
        <div className="store-card__head">
          <h2 className="auth-title" style={{ margin: 0 }}>الشكاوى والدعم</h2>
          <button
            type="button"
            className="auth-btn auth-btn--ghost btn-sm"
            onClick={() => void q.reload()}
          >
            تحديث
          </button>
        </div>
      </div>

      {q.loading && <Loading />}
      <ErrorBox message={q.error ?? act.error} />
      {!q.loading && (q.data ?? []).length === 0 && (
        <p className="auth-muted">لا توجد شكاوى أو تذاكر دعم حالياً.</p>
      )}

      {(q.data ?? []).map((t) => (
        <div key={t.id} className="auth-card">
          <div className="store-card__head">
            <strong>{t.subject}</strong>
            <span className={t.status === 'resolved' ? 'badge badge--ready' : 'badge badge--pending'}>
              {t.status === 'resolved' ? 'تم الرد' : 'مفتوحة'}
            </span>
          </div>
          <small className="auth-muted">
            {fmtTime(t.created_at)} · {t.user_name || 'زبون'} ·{' '}
            <a className="auth-link" href={`tel:${t.user_phone}`}>
              {t.user_phone}
            </a>
          </small>
          <p style={{ margin: '8px 0' }}>{t.message}</p>
          <div className="row">
            <input
              className="auth-input input-sm"
              placeholder="اكتب رد الإدارة..."
              value={replies[t.id] ?? t.admin_reply ?? ''}
              onChange={(e) => setReplies((prev) => ({ ...prev, [t.id]: e.target.value }))}
            />
            <button
              type="button"
              className="auth-btn btn-sm"
              disabled={act.busy}
              onClick={() => void replyTicket(t)}
            >
              إرسال الرد
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
