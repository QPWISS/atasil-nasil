import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { useAction, useLoad } from '@/lib/useLoad';
import { money } from '@/lib/money';
import { ErrorBox, Loading } from '@/components/common';

interface PromoRow {
  id: string;
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_order_amount: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  is_active: boolean;
}

export function AdminPromos({ cur }: { cur: string }) {
  const { account } = useAuth();
  const actorName = account?.fullName || account?.phone || 'مدير النظام';
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [minOrder, setMinOrder] = useState('0');
  const [maxUses, setMaxUses] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const act = useAction();

  const q = useLoad(
    async () =>
      rows<PromoRow>(
        await sb().from('promo_codes').select('*').order('created_at', { ascending: false }),
      ),
    [],
  );

  async function createPromo(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      const cleanCode = code.trim().toUpperCase().replace(/\s+/g, '');
      const val = Number(discountValue);
      const minVal = Number(minOrder || '0');
      const maxVal = maxUses.trim() ? Number(maxUses) : null;

      if (cleanCode.length < 3) throw new Error('اكتب كود خصم من 3 أحرف أو أرقام على الأقل.');
      if (!Number.isFinite(val) || val <= 0) throw new Error('قيمة الخصم غير صحيحة.');
      if (discountType === 'percent' && val > 100) throw new Error('النسبة المئوية لازم تكون بين 1 و 100.');
      if (!Number.isFinite(minVal) || minVal < 0) throw new Error('الحد الأدنى غير صحيح.');
      if (maxVal !== null && (!Number.isInteger(maxVal) || maxVal < 1)) {
        throw new Error('عدد الاستخدامات لازم يكون رقم صحيح أكبر من 0.');
      }

      const { error } = await sb().from('promo_codes').insert({
        code: cleanCode,
        discount_type: discountType,
        discount_value: val,
        min_order_amount: minVal,
        max_uses: maxVal,
        expires_at: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : null,
        is_active: true,
      });
      if (error) throw error;

      await logAudit({
        actorName,
        action: 'create_promo',
        entityType: 'promo_codes',
        entityId: cleanCode,
        details: { discount_type: discountType, discount_value: val },
      });

      setCode('');
      setDiscountValue('');
      setMinOrder('0');
      setMaxUses('');
      setExpiresAt('');
    });
    if (ok) await q.reload();
  }

  async function toggleActive(p: PromoRow) {
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('promo_codes')
        .update({ is_active: !p.is_active })
        .eq('id', p.id);
      if (error) throw error;
    });
    if (ok) await q.reload();
  }

  async function removePromo(p: PromoRow) {
    if (!window.confirm(`حذف كود الخصم ${p.code}؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('promo_codes').delete().eq('id', p.id);
      if (error) throw error;
    });
    if (ok) await q.reload();
  }

  return (
    <div className="page">
      <form className="auth-card auth-form" onSubmit={(e) => void createPromo(e)}>
        <h2 className="auth-title">إضافة كود خصم جديد</h2>
        <input
          className="auth-input auth-ltr"
          placeholder="الكود (مثال: MAREA10)"
          style={{ textTransform: 'uppercase' }}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <div className="row">
          <select
            className="auth-input"
            style={{ flex: 1 }}
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed')}
          >
            <option value="percent">نسبة مئوية (%)</option>
            <option value="fixed">مبلغ ثابت ({cur})</option>
          </select>
          <input
            className="auth-input auth-ltr"
            style={{ flex: 1 }}
            type="number"
            min="0.01"
            step="0.01"
            placeholder={discountType === 'percent' ? 'النسبة (مثلاً 10)' : `المبلغ (${cur})`}
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
          />
        </div>
        <div className="row">
          <label className="auth-label" style={{ flex: 1, margin: 0 }}>
            أقل قيمة طلب ({cur})
            <input
              className="auth-input auth-ltr"
              type="number"
              min="0"
              step="0.01"
              value={minOrder}
              onChange={(e) => setMinOrder(e.target.value)}
            />
          </label>
          <label className="auth-label" style={{ flex: 1, margin: 0 }}>
            أقصى عدد استخدام (اختياري)
            <input
              className="auth-input auth-ltr"
              type="number"
              min="1"
              placeholder="بلا حد"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
            />
          </label>
        </div>
        <label className="auth-label">
          تاريخ الانتهاء (اختياري)
          <input
            className="auth-input auth-ltr"
            type="date"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
          />
        </label>
        <ErrorBox message={act.error} />
        <button type="submit" className="auth-btn" disabled={act.busy}>
          إنشاء كود الخصم
        </button>
      </form>

      {q.loading && <Loading />}
      <ErrorBox message={q.error} />
      {(q.data ?? []).map((p) => (
        <div key={p.id} className="product product--col">
          <div className="store-card__head">
            <strong className="auth-ltr">{p.code}</strong>
            <span className={p.is_active ? 'badge badge--ready' : 'badge badge--cancelled'}>
              {p.is_active ? 'فعّال' : 'متوقف'}
            </span>
          </div>
          <small className="auth-muted">
            الخصم:{' '}
            {p.discount_type === 'percent'
              ? `${p.discount_value}%`
              : money(p.discount_value, cur)}
            {p.min_order_amount > 0 ? ` · أقل طلب ${money(p.min_order_amount, cur)}` : ''}
            {' · '}الاستخدام: {p.used_count}
            {p.max_uses ? ` / ${p.max_uses}` : ''}
            {p.expires_at ? ` · ينتهي ${p.expires_at.slice(0, 10)}` : ''}
          </small>
          <div className="row">
            <button
              type="button"
              className="auth-btn auth-btn--ghost btn-sm"
              disabled={act.busy}
              onClick={() => void toggleActive(p)}
            >
              {p.is_active ? 'إيقاف' : 'تفعيل'}
            </button>
            <button
              type="button"
              className="auth-btn auth-btn--ghost btn-sm"
              disabled={act.busy}
              onClick={() => void removePromo(p)}
            >
              حذف
            </button>
          </div>
        </div>
      ))}
      {!q.loading && (q.data ?? []).length === 0 && (
        <p className="auth-muted">ما في أكواد خصم بعد.</p>
      )}
    </div>
  );
}
