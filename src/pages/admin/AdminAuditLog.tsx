import { useState } from 'react';
import { sb, rows } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import type { AuditLogEntry } from '@/lib/audit';
import { ErrorBox, Loading } from '@/components/common';

const ACTION_LABELS: Record<string, string> = {
  update_settings: 'تحديث الإعدادات',
  change_currency: 'تغيير العملة',
  update_price: 'تعديل سعر',
  update_order: 'تحديث حالة طلب',
  assign_driver: 'تعيين سائق لطلب',
  driver_pickup: 'استلام طلب من السائق',
  driver_deliver: 'تسليم طلب من السائق',
  update_role: 'تعديل صلاحية مستخدم',
  update_user_block: 'حظر/فك حظر مستخدم',
};

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleString('ar-SY', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

export function AdminAuditLog() {
  const [filter, setFilter] = useState('');
  const q = useLoad(
    async () =>
      rows<AuditLogEntry>(
        await sb()
          .from('audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
      ),
    [],
  );

  const list = (q.data ?? []).filter((item) => {
    if (!filter.trim()) return true;
    const term = filter.trim().toLowerCase();
    return (
      item.action.toLowerCase().includes(term) ||
      item.entity_type.toLowerCase().includes(term) ||
      (item.actor_name ?? '').toLowerCase().includes(term) ||
      JSON.stringify(item.details ?? {}).toLowerCase().includes(term)
    );
  });

  return (
    <section className="page">
      <div className="auth-card">
        <div className="store-card__head">
          <h2 className="auth-title" style={{ margin: 0 }}>سجل التدقيق</h2>
          <button
            type="button"
            className="auth-btn auth-btn--ghost btn-sm"
            onClick={() => void q.reload()}
            disabled={q.loading}
          >
            تحديث
          </button>
        </div>
        <input
          className="auth-input"
          placeholder="بحث بالعملية أو المستخدم..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ marginTop: 10 }}
        />
      </div>

      {q.loading && <Loading />}
      <ErrorBox message={q.error} />

      {!q.loading && list.length === 0 && (
        <p className="auth-muted">لا توجد حركات مسجّلة بعد.</p>
      )}

      {list.map((item) => (
        <div key={item.id} className="product product--col">
          <div className="store-card__head">
            <strong>{ACTION_LABELS[item.action] ?? item.action}</strong>
            <small className="auth-muted">{formatTime(item.created_at)}</small>
          </div>
          <div className="auth-muted" style={{ fontSize: 13 }}>
            المنفّذ: {item.actor_name || 'النظام'} • القسم: {item.entity_type}
            {item.entity_id ? ` (${item.entity_id})` : ''}
          </div>
          {item.details && Object.keys(item.details).length > 0 && (
            <div
              className="auth-muted"
              style={{
                fontSize: 12,
                background: 'rgba(0,0,0,0.04)',
                padding: '6px 8px',
                borderRadius: 8,
                direction: 'ltr',
                textAlign: 'left',
                overflowX: 'auto',
              }}
            >
              {JSON.stringify(item.details)}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
