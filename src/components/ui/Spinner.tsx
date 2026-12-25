interface SpinnerProps {
  size?: 'sm' | 'md';
  label?: string;
}

export function Spinner({ size = 'md', label = 'جارٍ التحميل' }: SpinnerProps) {
  return <span role="status" aria-label={label} className={`spinner spinner--${size}`} />;
}
