export function CartSwitchModal({
  currentStoreName,
  nextStoreName,
  onConfirm,
  onCancel,
}: {
  currentStoreName: string;
  nextStoreName: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
        <h3 className="auth-title" style={{ margin: '0 0 8px' }}>
          🛒 تبديل المتجر في السلّة؟
        </h3>
        <p className="auth-muted" style={{ margin: '0 0 14px', fontSize: 14, lineHeight: 1.65 }}>
          سلّتك الحالية تحتوي على منتجات من متجر <strong>«{currentStoreName}»</strong>.
          إذا أضفت من <strong>«{nextStoreName}»</strong> سيتم تفريغ السلة السابقة والبدء بسلة جديدة.
        </p>
        <div className="row">
          <button
            type="button"
            className="sky-pill-btn"
            style={{ flex: 1, padding: '11px 14px' }}
            onClick={onConfirm}
          >
            بدء سلة جديدة
          </button>
          <button
            type="button"
            className="pill-btn"
            style={{ flex: 1, padding: '11px 14px' }}
            onClick={onCancel}
          >
            الاحتفاظ بالسلة الحالية
          </button>
        </div>
      </div>
    </div>
  );
}
