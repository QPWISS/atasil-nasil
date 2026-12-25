import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { useSettings } from '@/features/settings/useSettings';
import { sb, rows } from '@/lib/api';
import { useAction, useLoad } from '@/lib/useLoad';
import { isAdmin } from '@/lib/roles';
import { formatAutoScheduleLabel, storeStatusInfo } from '@/lib/storeHours';
import type { Category, Store } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';
import { StoreOffersTab } from '@/pages/store/StoreOffersTab';
import { StoreOrders } from '@/pages/store/StoreOrders';
import { StoreProducts } from '@/pages/store/StoreProducts';
import { StoreSectionsTab } from '@/pages/store/StoreSectionsTab';
import { StoreSettingsTab } from '@/pages/store/StoreSettingsTab';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

type StoreTab = 'orders' | 'products' | 'sections' | 'offers' | 'settings';

export function StorePanelPage() {
  const { session, account } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const uid = session?.user.id ?? '';
  const admin = account ? isAdmin(account.roles) : false;
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';
  const [pick, setPick] = useState('');
  const toggle = useAction();

  const rawTab = searchParams.get('tab') || 'orders';
  const tab: StoreTab =
    rawTab === 'products' || rawTab === 'sections' || rawTab === 'offers' || rawTab === 'settings'
      ? rawTab
      : 'orders';

  const stores = useLoad(
    async () => {
      if (admin) {
        return rows<Store>(await sb().from('stores').select('*').order('name'));
      }
      const staff = rows<{ store_id: string }>(
        await sb().from('store_staff').select('store_id').eq('user_id', uid),
      );
      if (staff.length === 0) return [];
      return rows<Store>(
        await sb()
          .from('stores')
          .select('*')
          .in(
            'id',
            staff.map((s) => s.store_id),
          ),
      );
    },
    [uid, admin],
  );

  const cats = useLoad(
    async () => rows<Category>(await sb().from('categories').select('id, name, icon, sort, is_active')),
    [],
  );

  const list = stores.data ?? [];
  const current = list.find((s) => s.id === pick) ?? list[0] ?? null;
  const currentSections = Array.isArray(current?.menu_sections) ? current.menu_sections : [];
  const catObj = current?.category_id
    ? (cats.data ?? []).find((c) => c.id === current.category_id)
    : undefined;

  async function setOpen(open: boolean) {
    if (!current) return;
    const ok = await toggle.run(async () => {
      const { error } = await sb().rpc('set_store_open', { p_store: current.id, p_open: open });
      if (error) throw error;
    });
    if (ok) await stores.reload();
  }

  if (stores.loading) return <Loading />;

  return (
    <div className="page">
      <ErrorBox message={stores.error ?? toggle.error} />

      {!current ? (
        <div className="empty-box" style={{ textAlign: 'center', padding: '28px 16px' }}>
          <div style={{ fontSize: 38, marginBottom: 8 }}>⏳</div>
          <strong style={{ display: 'block', color: 'var(--primary)', fontSize: 16 }}>
            لا يوجد متجر مرتبط بحسابك
          </strong>
          <p className="auth-muted" style={{ marginTop: 6 }}>
            تواصل مع الإدارة لربط حسابك بمتجرك.
          </p>
        </div>
      ) : (
        <>
          {list.length > 1 && (
            <select
              className="auth-input"
              style={{ background: '#ffffff' }}
              value={current.id}
              onChange={(e) => setPick(e.target.value)}
            >
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  🏪 {s.name}
                </option>
              ))}
            </select>
          )}

          {/* بطاقة المتجر العليا تماماً مثل صور mare-main */}
          <section className="admin-list-card store-owner-head">
            <div className="store-owner-head__info">
              <strong className="store-owner-head__name">{current.name}</strong>
              <div className="auth-muted" style={{ fontSize: 13, marginTop: 2 }}>
                {current.is_direct_category ? '⚡ قسم خدمات مباشر' : catObj ? `${catObj.icon || '🛒'} ${catObj.name}` : '🏪 متجر'}
                {current.auto_schedule_enabled ? ` · 🕒 تلقائي (${formatAutoScheduleLabel(current.open_time, current.close_time) || 'مفعّل'})` : current.working_hours ? ` · ${current.working_hours}` : ''}{!storeStatusInfo(current).open && current.is_open ? ' · خارج ساعات الدوام' : ''}
              </div>
            </div>
            <button
              type="button"
              className={current.is_open ? 'sky-pill-btn store-open-pill' : 'pill-btn store-open-pill'}
              disabled={toggle.busy}
              onClick={() => void setOpen(!current.is_open)}
            >
              {current.is_open ? '🟢 مفتوح' : '⚪ مغلق'}
            </button>
          </section>

          {/* زر وضع الزبون تماماً مثل صور mare-main */}
          <button
            type="button"
            className="pill-btn"
            style={{ width: '100%', padding: '11px 14px', fontSize: 15 }}
            onClick={() => navigate('/')}
          >
            🛍️ وضع الزبون: تصفح المتاجر والطلب منها
          </button>

          {tab === 'orders' && <StoreOrders storeId={current.id} cur={cur} />}
          {tab === 'products' && (
            <StoreProducts storeId={current.id} cur={cur} sections={currentSections} categoryName={catObj?.name} categoryIcon={catObj?.icon} />
          )}
          {tab === 'sections' && (
            <StoreSectionsTab store={current} onSaved={stores.reload} />
          )}
          {tab === 'offers' && (
            <StoreOffersTab store={current} cur={cur} onSaved={stores.reload} />
          )}
          {tab === 'settings' && (
            <StoreSettingsTab store={current} onSaved={stores.reload} />
          )}
        </>
      )}
    </div>
  );
}
