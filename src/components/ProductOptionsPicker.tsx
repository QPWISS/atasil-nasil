import { findColorSwatch, isColorGroupName } from '@/lib/categoryMeta';
import { money } from '@/lib/money';
import type { ProductOptionGroup, SelectedProductOption } from '@/lib/types';

export function ProductOptionsPicker({
  groups,
  selected,
  cur,
  onChange,
}: {
  groups: ProductOptionGroup[];
  selected: SelectedProductOption[];
  cur: string;
  onChange: (next: SelectedProductOption[]) => void;
}) {
  if (groups.length === 0) return null;

  function isSelected(groupName: string, label: string) {
    return selected.some((o) => o.group === groupName && o.label === label);
  }

  function toggleChoice(group: ProductOptionGroup, label: string, priceDelta: number) {
    const exists = isSelected(group.name, label);
    if (group.multi) {
      const next = exists
        ? selected.filter((o) => !(o.group === group.name && o.label === label))
        : [...selected, { group: group.name, label, price_delta: priceDelta }];
      onChange(next);
    } else {
      const withoutGroup = selected.filter((o) => o.group !== group.name);
      if (exists && !group.required) {
        onChange(withoutGroup);
      } else {
        onChange([...withoutGroup, { group: group.name, label, price_delta: priceDelta }]);
      }
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, margin: '10px 0' }}>
      {groups.map((grp) => {
        const isColor = isColorGroupName(grp.name);
        return (
          <div key={grp.name} className="opt-group-box">
            <div className="store-card__head" style={{ marginBottom: 7 }}>
              <strong style={{ fontSize: 14, color: 'var(--primary)' }}>
                {isColor ? `🎨 ${grp.name}` : grp.name}
              </strong>
              <span className="badge" style={{ fontSize: 11 }}>
                {grp.required ? 'مطلوب' : grp.multi ? 'اختياري · متعدد' : 'اختياري'}
              </span>
            </div>
            <div className="opt-choices-wrap">
              {grp.choices.map((ch) => {
                const active = isSelected(grp.name, ch.label);
                const sw = isColor ? findColorSwatch(ch.label) : null;
                return (
                  <button
                    key={ch.label}
                    type="button"
                    className={
                      isColor
                        ? active
                          ? 'color-chip color-chip--active'
                          : 'color-chip'
                        : active
                          ? 'opt-chip opt-chip--active'
                          : 'opt-chip'
                    }
                    onClick={() => toggleChoice(grp, ch.label, ch.price_delta)}
                  >
                    {isColor && (
                      <span
                        className={
                          sw?.light ? 'color-swatch-dot color-swatch-dot--light' : 'color-swatch-dot'
                        }
                        style={{
                          background: sw ? sw.hex : 'linear-gradient(135deg, #3399ff, #ec4899)',
                        }}
                        aria-hidden="true"
                      />
                    )}
                    <span>{ch.label}</span>
                    {ch.price_delta > 0 && <small>+{money(ch.price_delta, cur)}</small>}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
