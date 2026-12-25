import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import { AppShell } from './AppShell';
import { RouteError } from './RouteError';
import { HomePage } from '@/pages/HomePage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { RequireAuth } from '@/features/auth/RequireAuth';
import { RequireRole } from '@/features/auth/RequireRole';
import { Loading } from '@/components/common';

const CategoryPage = lazy(() =>
  import('@/pages/CategoryPage').then((m) => ({ default: m.CategoryPage })),
);
const ShopPage = lazy(() =>
  import('@/pages/ShopPage').then((m) => ({ default: m.ShopPage })),
);
const CartPage = lazy(() =>
  import('@/pages/CartPage').then((m) => ({ default: m.CartPage })),
);
const LoginPage = lazy(() =>
  import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('@/pages/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const StatusPage = lazy(() =>
  import('@/pages/StatusPage').then((m) => ({ default: m.StatusPage })),
);
const ChangePasswordPage = lazy(() =>
  import('@/pages/ChangePasswordPage').then((m) => ({ default: m.ChangePasswordPage })),
);
const AccountPage = lazy(() =>
  import('@/pages/AccountPage').then((m) => ({ default: m.AccountPage })),
);
const CustomDeliveryPage = lazy(() =>
  import('@/pages/CustomDeliveryPage').then((m) => ({ default: m.CustomDeliveryPage })),
);
const OrdersPage = lazy(() =>
  import('@/pages/OrdersPage').then((m) => ({ default: m.OrdersPage })),
);
const OrderPage = lazy(() =>
  import('@/pages/OrderPage').then((m) => ({ default: m.OrderPage })),
);
const AddressesPage = lazy(() =>
  import('@/pages/AddressesPage').then((m) => ({ default: m.AddressesPage })),
);
const StorePanelPage = lazy(() =>
  import('@/pages/StorePanelPage').then((m) => ({ default: m.StorePanelPage })),
);
const DriverPage = lazy(() =>
  import('@/pages/DriverPage').then((m) => ({ default: m.DriverPage })),
);
const AdminPage = lazy(() =>
  import('@/pages/AdminPage').then((m) => ({ default: m.AdminPage })),
);

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'category/:categoryId', element: <Lazy><CategoryPage /></Lazy> },
      { path: 'status', element: <RequireRole roles={['super_admin']}><Lazy><StatusPage /></Lazy></RequireRole> },
      { path: 'login', element: <Lazy><LoginPage /></Lazy> },
      { path: 'register', element: <Lazy><RegisterPage /></Lazy> },
      { path: 'shop/:storeId', element: <Lazy><ShopPage /></Lazy> },
      { path: 'cart', element: <Lazy><CartPage /></Lazy> },
      { path: 'account', element: <RequireAuth><Lazy><AccountPage /></Lazy></RequireAuth> },
      { path: 'change-password', element: <RequireAuth><Lazy><ChangePasswordPage /></Lazy></RequireAuth> },
      { path: 'orders', element: <RequireAuth><Lazy><OrdersPage /></Lazy></RequireAuth> },
      { path: 'orders/:orderId', element: <RequireAuth><Lazy><OrderPage /></Lazy></RequireAuth> },
      { path: 'addresses', element: <RequireAuth><Lazy><AddressesPage /></Lazy></RequireAuth> },
      { path: 'custom-delivery', element: <RequireAuth><Lazy><CustomDeliveryPage /></Lazy></RequireAuth> },
      { path: 'store', element: <RequireRole roles={['store_manager']}><Lazy><StorePanelPage /></Lazy></RequireRole> },
      { path: 'driver', element: <RequireRole roles={['driver']}><Lazy><DriverPage /></Lazy></RequireRole> },
      { path: 'admin', element: <RequireRole roles={['admin', 'super_admin']}><Lazy><AdminPage /></Lazy></RequireRole> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
