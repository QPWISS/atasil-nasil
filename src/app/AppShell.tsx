import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { useCart } from '@/features/cart/CartContext';
import { sb } from '@/lib/api';
import { useNetworkStatus } from '@/lib/network';
import { hasRole, isAdmin, isSuperAdmin } from '@/lib/roles';
import { SplashScreen } from '@/components/SplashScreen';
import { UpdateBanner } from '@/components/UpdateBanner';
import { ScrollManager } from '@/components/ScrollManager';

function navClass({ isActive }: { isActive: boolean }): string {
  return isActive ? 'nav__item nav__item--active' : 'nav__item';
}

const ADMIN_TABS = [
  { id: 'orders', label: 'الطلبات', icon: '🧾' },
  { id: 'stores', label: 'المحلات', icon: '🏪' },
  { id: 'drivers', label: 'السائقون', icon: '🛵' },
  { id: 'operations', label: 'العمليات', icon: '📡' },
  { id: 'more', label: 'المزيد', icon: '•••' },
] as const;

const STORE_TABS = [
  { id: 'orders', label: 'الطلبات', icon: '🧾' },
  { id: 'products', label: 'المنتجات', icon: '🍽️' },
  { id: 'sections', label: 'الأقسام', icon: '📂' },
  { id: 'offers', label: 'العروض', icon: '🏷️' },
  { id: 'settings', label: 'الإعدادات', icon: '⚙️' },
] as const;

interface BroadcastToast {
  id: string;
  target_audience: string;
  kind: 'general' | 'app_update';
  title: string;
  body: string;
}

export function AppShell() {
  const { session, account, signOut } = useAuth();
  const { count } = useCart();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [broadcast, setBroadcast] = useState<BroadcastToast | null>(null);
  const { offline, justRestored, recheck } = useNetworkStatus();
  const [checkingNet, setCheckingNet] = useState(false);

  const roles = account?.roles ?? [];
  const superAdmin = isSuperAdmin(roles);
  const admin = isAdmin(roles);
  const storeManager = hasRole(roles, 'store_manager');
  const driver = hasRole(roles, 'driver');
  const driverOnly = !admin && driver;

  const inAdminMode = admin && location.pathname.startsWith('/admin');
  const inDriverMode = !inAdminMode && driver && location.pathname.startsWith('/driver');
  const inStoreMode = !inAdminMode && !inDriverMode && (storeManager || admin) && location.pathname.startsWith('/store');
  const inRoleWorkspace = inAdminMode || inDriverMode || inStoreMode;

  const isHomeRoute = location.pathname === '/';
  const isAuthRoute = location.pathname === '/login' || location.pathname === '/register';
  const isOrderDetailRoute = location.pathname.startsWith('/orders/') && location.pathname.length > '/orders/'.length;
  const centeredTitle =
    location.pathname === '/cart'
      ? 'سلّتي'
      : location.pathname === '/orders'
        ? 'طلباتي'
        : location.pathname === '/account'
          ? 'حسابي'
          : location.pathname === '/addresses'
            ? 'العنوان'
            : location.pathname === '/change-password'
              ? 'تغيير كلمة السر'
              : location.pathname === '/custom-delivery'
                ? 'توصيل خاص'
                : null;

  const activeAdminTab = searchParams.get('tab') || 'operations';
  const activeStoreTab = searchParams.get('tab') || 'orders';

  useEffect(() => {
    const client = sb();
    const channel = client
      .channel('app-broadcasts-live')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'app_broadcasts' },
        (payload) => {
          const row = payload.new as BroadcastToast | undefined;
          if (!row) return;
          const aud = row.target_audience || 'all';
          const matches =
            aud === 'all' ||
            (aud === 'driver' && roles.includes('driver')) ||
            (aud === 'store_manager' && roles.includes('store_manager')) ||
            (aud === 'customer' && !admin && !roles.includes('driver'));
          if (!matches) return;
          setBroadcast(row);
          if ('Notification' in window && Notification.permission === 'granted') {
            try {
              new Notification(row.title, { body: row.body, dir: 'rtl', lang: 'ar' });
            } catch {
              /* تجاهل إن تعذّر إشعار النظام */
            }
          }
        },
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [roles, admin]);

  async function handleSignOut() {
    await signOut();
    navigate('/login', { replace: true });
  }

  async function handleRecheckNet() {
    setCheckingNet(true);
    await recheck();
    setCheckingNet(false);
  }

  const workspaceRoleTitle = inAdminMode
    ? account?.fullName
      ? `${account.fullName} - مدير`
      : 'المدير العام'
    : inDriverMode
      ? account?.fullName
        ? `${account.fullName} - سائق`
        : 'سائق'
      : account?.fullName
        ? `${account.fullName} - مدير متجر`
        : 'مدير متجر';

  return (
    <div className={isAuthRoute ? 'shell shell--auth' : 'shell'}>
      <SplashScreen />
      <ScrollManager />
      <UpdateBanner />
      <a className="skip" href="#main">
        تخطي إلى المحتوى
      </a>

      {/* شريط انقطاع الإنترنت الثابت والواضح لجميع المستخدمين (زبون، مدير، متجر، سائق) */}
      {offline && (
        <div className="offline-sticky-bar" role="alert" aria-live="assertive">
          <div className="offline-sticky-bar__text">
            <strong>📡 انقطع الاتصال بالإنترنت</strong>
            <span>لن يتم إرسال أو حفظ أي إجراء حتى يعود الاتصال — لا تكرّر الطلب.</span>
          </div>
          <button
            type="button"
            className="offline-sticky-bar__btn"
            disabled={checkingNet}
            onClick={() => void handleRecheckNet()}
          >
            {checkingNet ? '…' : '🔄 تحديث'}
          </button>
        </div>
      )}

      {!offline && justRestored && (
        <div className="online-restored-bar" role="status">
          ✅ عاد الاتصال بالإنترنت
        </div>
      )}

      {inRoleWorkspace ? (
        <header className="shell__header shell__header--admin">
          <div className="admin-hdr__brand">
            <img src="/icon-192.png" alt="" width={42} height={42} className="shell__logo" />
            <div>
              <h1 className="shell__title">اتصل نصل</h1>
              <button
                type="button"
                className="hdr-mode-link"
                onClick={() => navigate('/', { state: { restoreScroll: true } })}
              >
                وضع الزبون
              </button>
            </div>
          </div>

          <div className="admin-hdr__user">
            {inAdminMode && <span aria-hidden="true">👑</span>}
            <span className="admin-hdr__name">{workspaceRoleTitle}</span>
          </div>

          <button
            type="button"
            className="admin-hdr__logout"
            onClick={() => void handleSignOut()}
          >
            خروج
          </button>
        </header>
      ) : isOrderDetailRoute ? (
        <header className="shell__header shell__header--title">
          <button
            type="button"
            className="hdr-back-btn"
            aria-label="رجوع"
            onClick={() => navigate('/orders', { state: { restoreScroll: true } })}
          >
            →
          </button>
          <h1 className="shell__title">تفاصيل الطلب</h1>
        </header>
      ) : centeredTitle ? (
        <header className="shell__header shell__header--title">
          {(location.pathname === '/addresses' || location.pathname === '/change-password' || location.pathname === '/custom-delivery') && (
            <button
              type="button"
              className="hdr-back-btn"
              aria-label="رجوع"
              onClick={() => navigate(-1)}
            >
              →
            </button>
          )}
          <h1 className="shell__title">{centeredTitle}</h1>
          {admin && (
            <button
              type="button"
              className="hdr-corner-btn"
              onClick={() => navigate('/admin')}
            >
              👑 الإدارة
            </button>
          )}
          {!admin && storeManager && (
            <button
              type="button"
              className="hdr-corner-btn"
              onClick={() => navigate('/store')}
            >
              🏪 المتجر
            </button>
          )}
          {!admin && !storeManager && driver && (
            <button
              type="button"
              className="hdr-corner-btn"
              onClick={() => navigate('/driver')}
            >
              🛵 السائق
            </button>
          )}
        </header>
      ) : !isAuthRoute ? (
        <header
          className={
            isHomeRoute && !driverOnly
              ? 'shell__header shell__header--home'
              : 'shell__header shell__header--customer'
          }
        >
          <div className="admin-hdr__brand">
            <img src="/icon-192.png" alt="" width={44} height={44} className="shell__logo" />
            <div>
              <h1 className="shell__title">اتصل نصل</h1>
              <div className="shell__sub">
                {driverOnly ? 'تصفّح للاطلاع فقط' : 'أهلاً بك · طلباتك تصلك بسرعة'}
              </div>
            </div>
          </div>

          {admin && (
            <button
              type="button"
              className="hdr-switch-btn"
              onClick={() => navigate('/admin')}
            >
              👑 {superAdmin ? 'لوحة المدير العام' : 'لوحة المدير'}
            </button>
          )}
          {!admin && storeManager && (
            <button
              type="button"
              className="hdr-switch-btn"
              onClick={() => navigate('/store')}
            >
              🏪 لوحة المتجر
            </button>
          )}
          {!admin && !storeManager && driver && (
            <button
              type="button"
              className="hdr-switch-btn"
              onClick={() => navigate('/driver')}
            >
              ↩️ رجوع للسائق
            </button>
          )}
        </header>
      ) : null}

      {broadcast && (
        <div className="broadcast-toast" role="status">
          <div style={{ flex: 1 }}>
            <strong>{broadcast.kind === 'app_update' ? '🔄 ' : '📣 '}{broadcast.title}</strong>
            {broadcast.body && <p>{broadcast.body}</p>}
          </div>
          <div className="row" style={{ gap: 6 }}>
            {broadcast.kind === 'app_update' && (
              <button
                type="button"
                className="auth-btn btn-sm"
                onClick={() => window.location.reload()}
              >
                تحديث الآن
              </button>
            )}
            <button
              type="button"
              className="auth-btn auth-btn--ghost btn-sm"
              onClick={() => setBroadcast(null)}
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      <main className="shell__main" id="main">
        <Outlet />
      </main>

      {!isAuthRoute && (
        <nav
          className={inAdminMode || inStoreMode ? 'shell__nav shell__nav--five' : 'shell__nav'}
          aria-label="التنقل الرئيسي"
        >
          {inAdminMode ? (
            ADMIN_TABS.map((t) => {
              const active = activeAdminTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={active ? 'nav__item nav__item--btn nav__item--active' : 'nav__item nav__item--btn'}
                  onClick={() => {
                    const hasSub = Boolean(searchParams.get('sec'));
                    if (active && !hasSub) {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    } else {
                      navigate(`/admin?tab=${t.id}`, { state: { restoreScroll: true } });
                    }
                  }}
                >
                  <span aria-hidden="true">{t.icon}</span>
                  <small>{t.label}</small>
                </button>
              );
            })
          ) : inStoreMode ? (
            STORE_TABS.map((t) => {
              const active = activeStoreTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={active ? 'nav__item nav__item--btn nav__item--active' : 'nav__item nav__item--btn'}
                  onClick={() => {
                    if (active) {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    } else {
                      navigate(`/store?tab=${t.id}`, { state: { restoreScroll: true } });
                    }
                  }}
                >
                  <span aria-hidden="true">{t.icon}</span>
                  <small>{t.label}</small>
                </button>
              );
            })
          ) : driverOnly ? (
            <>
              <NavLink to="/driver" state={{ restoreScroll: true }} className={navClass}>
                <span aria-hidden="true">🛵</span>
                <small>الطلبات</small>
              </NavLink>
              <NavLink to="/" end state={{ restoreScroll: true }} className={navClass}>
                <span aria-hidden="true">🏪</span>
                <small>المتاجر</small>
              </NavLink>
              <NavLink to="/account" state={{ restoreScroll: true }} className={navClass}>
                <span aria-hidden="true">👤</span>
                <small>حسابي</small>
              </NavLink>
            </>
          ) : (
            <>
              <NavLink to="/" end state={{ restoreScroll: true }} className={navClass}>
                <span aria-hidden="true">🏠</span>
                <small>الرئيسية</small>
              </NavLink>
              <NavLink to="/cart" state={{ restoreScroll: true }} className={navClass}>
                <span aria-hidden="true">🛒</span>
                {count > 0 && <span className="nav-badge">{count}</span>}
                <small>سلّتي</small>
              </NavLink>
              <NavLink to="/orders" state={{ restoreScroll: true }} className={navClass}>
                <span aria-hidden="true">🧾</span>
                <small>طلباتي</small>
              </NavLink>
              <NavLink to={session ? '/account' : '/login'} state={{ restoreScroll: true }} className={navClass}>
                <span aria-hidden="true">👤</span>
                <small>{session ? 'حسابي' : 'دخول'}</small>
              </NavLink>
            </>
          )}
        </nav>
      )}
    </div>
  );
}
