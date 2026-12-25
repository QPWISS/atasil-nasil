import { STATUS_LABELS, type OrderItem, type OrderStatus } from '@/lib/types';

export function Loading() {
  return <p className="auth-muted">جارٍ التحميل…</p>;
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="auth-error" role="alert">
      {message}
    </p>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={t.id === value}
          className={t.id === value ? 'tab tab--active' : 'tab'}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const label = (STATUS_LABELS as Record<string, string>)[status] ?? status;
  return <span className={`badge badge--${status}`}>{label}</span>;
}

export function ItemsList({ items }: { items: OrderItem[] }) {
  return (
    <ul className="items">
      {items.map((i) => (
        <li key={i.id}>
          {i.qty} × {i.name}
        </li>
      ))}
    </ul>
  );
}

const STEPPER_LABELS = ['تم إرسال الطلب', 'قيد التجهيز', 'في الطريق', 'تم التسليم'] as const;

export function orderStepIndex(status: OrderStatus): number {
  if (status === 'pending') return 0;
  if (status === 'accepted' || status === 'preparing' || status === 'ready') return 1;
  if (status === 'on_the_way') return 2;
  if (status === 'delivered') return 3;
  return -1;
}

export function OrderStepper({ status }: { status: OrderStatus }) {
  const active = orderStepIndex(status);
  if (active < 0) return null;
  return (
    <div className="h-stepper" aria-label="مراحل الطلب">
      <div className="h-stepper__line" />
      {STEPPER_LABELS.map((label, idx) => {
        const done = idx <= active;
        const isCurrent = idx === active && active < 3;
        const cls = isCurrent
          ? 'h-stepper__item h-stepper__item--done h-stepper__item--current'
          : done
            ? 'h-stepper__item h-stepper__item--done'
            : 'h-stepper__item';
        return (
          <div key={label} className={cls}>
            <div className="h-stepper__dot">{done ? '✓' : ''}</div>
            <span className="h-stepper__label">{label}</span>
          </div>
        );
      })}
    </div>
  );
}
