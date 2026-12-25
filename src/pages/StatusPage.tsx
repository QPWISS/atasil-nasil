import { useQuery } from '@tanstack/react-query';
import { Button, Card, Spinner, Tag } from '@/components/ui';
import { loadEnv } from '@/lib/env';
import { getSupabase } from '@/lib/supabase';

async function pingDatabase(): Promise<number> {
  const { data, error } = await getSupabase().from('app_settings').select('key').eq('audience', 'public').limit(1);
  if (error) throw error;
  return data?.length ?? 0;
}

function describeError(e: unknown): string {
  const err = e as { code?: string; message?: string } | null;
  if (err?.code === '42P01' || err?.message?.includes('does not exist') || err?.code === 'PGRST205') {
    return 'جداول قاعدة البيانات غير موجودة بعد. نفّذ ملف الترحيل 0001_foundation.sql.';
  }
  return err?.message ?? 'خطأ غير معروف';
}

/** صفحة فحص سريعة: تتأكد من إعدادات البيئة ومن الاتصال بقاعدة البيانات بعد النشر. */
export function StatusPage() {
  const env = loadEnv();
  const db = useQuery({ queryKey: ['status', 'db'], queryFn: pingDatabase, retry: false });
  const host = env.ok ? new URL(env.env.supabaseUrl).host : '—';

  return (
    <>
      <Card>
        <h2>حالة التطبيق</h2>
        <div className="kv">
          <span>البيئة</span>
          <b>{env.ok ? env.env.appEnv : '—'}</b>
        </div>
        <div className="kv">
          <span>خادم البيانات</span>
          <b dir="ltr">{host}</b>
        </div>
        <div className="kv">
          <span>الوضع</span>
          <b>{import.meta.env.PROD ? 'إنتاج' : 'تطوير'}</b>
        </div>
      </Card>
      <Card>
        <h3>الاتصال بقاعدة البيانات</h3>
        {db.isPending ? <Spinner /> : null}
        {db.isSuccess ? <Tag tone="ok">يعمل ✓</Tag> : null}
        {db.isError ? (
          <>
            <Tag tone="bad">فشل</Tag>
            <p className="muted">{describeError(db.error)}</p>
          </>
        ) : null}
        <div className="spacer" />
        <Button variant="secondary" size="sm" loading={db.isFetching} onClick={() => void db.refetch()}>
          إعادة الفحص
        </Button>
      </Card>
    </>
  );
}
