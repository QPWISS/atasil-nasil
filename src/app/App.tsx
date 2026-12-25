import { RouterProvider } from 'react-router-dom';
import { loadEnv } from '@/lib/env';
import { ErrorBoundary } from './ErrorBoundary';
import { Providers } from './providers';
import { router } from './router';

function ConfigError({ errors }: { errors: string[] }) {
  return (
    <div className="fatal" role="alert">
      <h1>إعدادات التطبيق ناقصة</h1>
      <p>لم تُضبط متغيرات البيئة بشكل صحيح:</p>
      <ul className="fatal__list">
        {errors.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
      <p>راجع ملف README (قسم متغيرات البيئة).</p>
    </div>
  );
}

export function App() {
  const env = loadEnv();
  if (!env.ok) return <ConfigError errors={env.errors} />;
  return (
    <ErrorBoundary>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </ErrorBoundary>
  );
}
