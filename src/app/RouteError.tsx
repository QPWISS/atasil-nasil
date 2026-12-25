import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { logger } from '@/lib/logger';

export function RouteError() {
  const error = useRouteError();
  logger.error('Route error', error);
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div className="fatal" role="alert">
      <h1>{notFound ? 'الصفحة غير موجودة' : 'تعذّر عرض الصفحة'}</h1>
      <p>{notFound ? 'تأكد من الرابط ثم حاول مجدداً.' : 'حدث خطأ أثناء تحميل هذه الصفحة.'}</p>
      <a className="btn btn--primary" href="/">
        العودة إلى الرئيسية
      </a>
    </div>
  );
}
