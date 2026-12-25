import { describe, expect, it } from 'vitest';
import { hasRole, homeRouteFor, isAdmin, isAppRole, isSuperAdmin } from './roles';

describe('roles', () => {
  it('validates role names', () => {
    expect(isAppRole('driver')).toBe(true);
    expect(isAppRole('root')).toBe(false);
    expect(isAppRole(5)).toBe(false);
  });
  it('treats super_admin as an admin', () => {
    expect(isAdmin(['super_admin'])).toBe(true);
    expect(isAdmin(['customer'])).toBe(false);
    expect(isSuperAdmin(['admin'])).toBe(false);
    expect(hasRole(['driver', 'customer'], 'driver')).toBe(true);
  });
  it('picks the right home route', () => {
    expect(homeRouteFor(['customer'])).toBe('/');
    expect(homeRouteFor(['customer', 'driver'])).toBe('/driver');
    expect(homeRouteFor(['store_manager', 'customer'])).toBe('/store');
    expect(homeRouteFor(['admin', 'driver'])).toBe('/admin');
  });
});
