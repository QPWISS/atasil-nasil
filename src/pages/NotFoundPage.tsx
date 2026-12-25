import { Link } from 'react-router-dom';
import { Card } from '@/components/ui';

export function NotFoundPage() {
  return (
    <Card>
      <h2>الصفحة غير موجودة</h2>
      <p className="muted">تأكد من الرابط، أو عد إلى الصفحة الرئيسية.</p>
      <Link className="btn btn--primary" to="/">
        الرئيسية
      </Link>
    </Card>
  );
}
