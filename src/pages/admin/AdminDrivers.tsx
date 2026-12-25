import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { normalizePhone } from '@/lib/phone';
import { useAction, useLoad } from '@/lib/useLoad';
import { money } from '@/lib/money';
import { ErrorBox, Loading } from '@/components/common';

interface DriverRoleRow {
  user_id: string;
}

interface ProfileRow {
  id: string;
  full_name: string;
  phone: string;
}

interface DriverShift {
  driver_id: string;
  driver_name: string;
  driver_phone: string;
  is_online: boolean;
}

interface LedgerRow {
  id: string;
  driver_id: string;
  amount: number;
}

interface MergedDriver {
  id: string;
  name: string;
  phone: string;
  isOnline: boolean;
  balance: number;
}

function toWhatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('09') && digits.length === 10) {
    return `963${digits.slice(1)}`;
  }
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

export function AdminDrivers({ cur }: { cur: string }) {
  const { account } = useAuth();
  const actorName = account?.fullName || account?.phone || 'مدير النظام';
  const [showAdd, setShowAdd] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [openWalletId, setOpenWalletId] = useState<string | null>(null);
  const [settleInputs, setSettleInputs] = useState<Record<string, string>>({});
  const act = useAction();

  const dataQ = useLoad<MergedDriver[]>(
    async () => {
      const [roleRows, shiftRows, ledgerRows] = await Promise.all([
        rows<DriverRoleRow>(
          await sb().from('user_roles').select('user_id').eq('role', 'driver'),
        ),
        rows<DriverShift>(
          await sb()
            .from('driver_shifts')
            .select('driver_id, driver_name, driver_phone, is_online'),
        ),
        rows<LedgerRow>(
          await sb()
            .from('driver_ledger')
            .select('id, driver_id, amount')
            .order('created_at', { ascending: false })
            .limit(400),
        ),
      ]);

      const driverIds = Array.from(
        new Set([...roleRows.map((r) => r.user_id), ...shiftRows.map((s) => s.driver_id)]),
      );

      const profilesList =
        driverIds.length > 0
          ? rows<ProfileRow>(
              await sb().from('profiles').select('id, full_name, phone').in('id', driverIds),
            )
          : [];

      const profMap = new Map(profilesList.map((p) => [p.id, p]));
      const shiftMap = new Map(shiftRows.map((s) => [s.driver_id, s]));
      const balMap = new Map<string, number>();
      for (const l of ledgerRows) {
        balMap.set(l.driver_id, (balMap.get(l.driver_id) ?? 0) + Number(l.amount || 0));
      }

      const roleSet = new Set(roleRows.map((r) => r.user_id));

      return driverIds
        .filter((id) => roleSet.has(id) || shiftMap.has(id))
        .map((id) => {
          const p = profMap.get(id);
          const s = shiftMap.get(id);
          return {
            id,
            name: p?.full_name || s?.driver_name || 'سائق',
            phone: p?.phone || s?.driver_phone || '',
            isOnline: Boolean(s?.is_online),
            balance: balMap.get(id) ?? 0,
          };
        })
        .sort((a, b) => {
          if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
          return a.name.localeCompare(b.name, 'ar');
        });
    },
    [],
    15000,
  );

  async function addDriver(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      const p = normalizePhone(newPhone);
      if (!p) throw new Error('رقم الهاتف غير صحيح (مثال: 0991234567).');
      await sb().rpc('admin_set_role', { p_phone: p, p_role: 'customer', p_grant: false });
      const { error } = await sb().rpc('admin_set_role', {
        p_phone: p,
        p_role: 'driver',
        p_grant: true,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'grant_driver',
        entityType: 'users',
        entityId: p,
        details: { role: 'driver' },
      });
    });
    if (ok) {
      setNewPhone('');
      setShowAdd(false);
      await dataQ.reload();
    }
  }

  async function removeDriver(d: MergedDriver) {
    if (!d.phone) return;
    if (!window.confirm(`إزالة صفة السائق من «${d.name}» وإرجاعه لحساب زبون؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('admin_set_role', {
        p_phone: d.phone,
        p_role: 'driver',
        p_grant: false,
      });
      if (error) throw error;
      await sb().rpc('admin_set_role', {
        p_phone: d.phone,
        p_role: 'customer',
        p_grant: true,
      });
      await logAudit({
        actorName,
        action: 'revoke_driver',
        entityType: 'users',
        entityId: d.phone,
        details: { driver_name: d.name },
      });
    });
    if (ok) await dataQ.reload();
  }

  async function settle(d: MergedDriver) {
    const raw = settleInputs[d.id] ?? String(d.balance > 0 ? d.balance : 0);
    const amount = Number(raw);
    const ok = await act.run(async () => {
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('اكتب مبلغ تسوية صحيح أكبر من صفر.');
      }
      const { error } = await sb().rpc('settle_driver_wallet', {
        p_driver_id: d.id,
        p_driver_name: d.name || d.phone,
        p_amount: amount,
        p_note: 'تسوية حساب من الإدارة',
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'settle_driver',
        entityType: 'driver_ledger',
        entityId: d.phone || d.id,
        details: { driver_name: d.name, amount },
      });
    });
    if (ok) {
      setSettleInputs((prev) => ({ ...prev, [d.id]: '' }));
      setOpenWalletId(null);
      await dataQ.reload();
    }
  }

  const drivers = dataQ.data ?? [];

  return (
    <div className="page">
      <div className="section-top-bar">
        <h2 className="section-top-bar__title">السائقون</h2>
        <button
          type="button"
          className="sky-pill-btn"
          onClick={() => setShowAdd((v) => !v)}
        >
          {showAdd ? 'إغلاق' : '+ إضافة سائق'}
        </button>
      </div>

      {showAdd && (
        <form className="auth-card auth-form" onSubmit={(e) => void addDriver(e)}>
          <label className="auth-label">
            رقم هاتف السائق المسجّل بالتطبيق
            <input
              className="auth-input auth-ltr"
              type="tel"
              placeholder="0991234567"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
            />
          </label>
          <button type="submit" className="auth-btn" disabled={act.busy}>
            {act.busy ? 'جارٍ الإضافة…' : 'اعتماد كسائق'}
          </button>
        </form>
      )}

      {dataQ.loading && <Loading />}
      <ErrorBox message={dataQ.error ?? act.error} />

      {!dataQ.loading && drivers.length === 0 && (
        <div className="empty-box">لا يوجد سائقون مسجّلون بعد.</div>
      )}

      {drivers.map((d) => {
        const wa = d.phone ? toWhatsappNumber(d.phone) : '';
        const walletOpen = openWalletId === d.id;
        const val = settleInputs[d.id] ?? (d.balance > 0 ? String(d.balance) : '');
        return (
          <section key={d.id} className="admin-list-card">
            <div className="driver-card-top">
              <div>
                <strong className="driver-card-name">{d.name}</strong>
                <div className="driver-card-phone auth-ltr">{d.phone || '—'}</div>
              </div>
              <span className={d.isOnline ? 'status-dot-pill status-dot-pill--on' : 'status-dot-pill'}>
                <span className="status-dot" />
                {d.isOnline ? 'متصل' : 'غير متصل'}
              </span>
            </div>

            <div className="driver-wallet-line">
              <span>الكاش بذمّة السائق</span>
              <strong>{money(d.balance, cur)}</strong>
            </div>

            <div className="driver-actions-grid">
              <button
                type="button"
                className="driver-act-btn"
                onClick={() => setOpenWalletId(walletOpen ? null : d.id)}
              >
                <span aria-hidden="true">💰</span>
                <span>تسوية</span>
              </button>
              {d.phone ? (
                <a className="driver-act-btn" href={`tel:${d.phone}`}>
                  <span aria-hidden="true">📞</span>
                  <span>اتصال</span>
                </a>
              ) : (
                <span className="driver-act-btn driver-act-btn--disabled">اتصال</span>
              )}
              {wa ? (
                <a
                  className="driver-act-btn"
                  href={`https://wa.me/${wa}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span aria-hidden="true">💬</span>
                  <span>واتساب</span>
                </a>
              ) : (
                <span className="driver-act-btn driver-act-btn--disabled">واتساب</span>
              )}
              <button
                type="button"
                className="driver-act-btn driver-act-btn--danger"
                disabled={act.busy || !d.phone}
                onClick={() => void removeDriver(d)}
              >
                <span aria-hidden="true">🗑️</span>
                <span>حذف</span>
              </button>
            </div>

            {walletOpen && (
              <div className="row" style={{ marginTop: 10 }}>
                <input
                  className="auth-input auth-ltr input-sm"
                  style={{ flex: 1, maxWidth: 'none' }}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="مبلغ التسوية"
                  value={val}
                  onChange={(e) =>
                    setSettleInputs((prev) => ({ ...prev, [d.id]: e.target.value }))
                  }
                />
                <button
                  type="button"
                  className="auth-btn btn-sm"
                  disabled={act.busy || !val || Number(val) <= 0}
                  onClick={() => void settle(d)}
                >
                  تأكيد التسوية
                </button>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
