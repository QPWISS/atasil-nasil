import { describe, expect, it } from 'vitest';
import { readEnv } from './env';

const good = {
  VITE_SUPABASE_URL: 'https://abc.supabase.co/',
  VITE_SUPABASE_ANON_KEY: 'sb_publishable_0123456789abcdef',
  VITE_APP_ENV: 'staging',
};

describe('readEnv', () => {
  it('accepts a valid configuration and trims the URL', () => {
    const r = readEnv(good);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.env.supabaseUrl).toBe('https://abc.supabase.co');
      expect(r.env.appEnv).toBe('staging');
    }
  });
  it('defaults the environment name to development', () => {
    const r = readEnv({ ...good, VITE_APP_ENV: '' });
    expect(r.ok && r.env.appEnv).toBe('development');
  });
  it('reports every problem', () => {
    const r = readEnv({ VITE_SUPABASE_URL: 'http://abc.supabase.co', VITE_SUPABASE_ANON_KEY: 'x', VITE_APP_ENV: 'prod' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.length).toBe(3);
  });
  it('rejects missing values', () => {
    expect(readEnv({}).ok).toBe(false);
  });
});
