export const APP_ROLES = ['customer', 'driver', 'store_manager', 'admin', 'super_admin'] as const;

export type AppRole = (typeof APP_ROLES)[number];

export function isAppRole(value: unknown): value is AppRole {
  return typeof value === 'string' && (APP_ROLES as readonly string[]).includes(value);
}

export function hasRole(roles: readonly AppRole[], role: AppRole): boolean {
  return roles.includes(role);
}

/** المدير العام يملك صلاحيات المدير. */
export function isAdmin(roles: readonly AppRole[]): boolean {
  return roles.includes('admin') || roles.includes('super_admin');
}

export function isSuperAdmin(roles: readonly AppRole[]): boolean {
  return roles.includes('super_admin');
}

/** الصفحة الرئيسية الافتراضية لكل دور (تُستخدم بعد تسجيل الدخول). */
export function homeRouteFor(roles: readonly AppRole[]): string {
  if (isAdmin(roles)) return '/admin';
  if (roles.includes('store_manager')) return '/store';
  if (roles.includes('driver')) return '/driver';
  return '/';
}
