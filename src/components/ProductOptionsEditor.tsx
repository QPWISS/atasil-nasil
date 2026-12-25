import { useState } from 'react';
import {
  CLOTHING_SIZES,
  FASHION_COLORS,
  SHOE_SIZES,
  findColorSwatch,
  isColorGroupName,
} from '@/lib/categoryMeta';
import type { ProductOptionGroup } from '@/lib/types';

export function ProductOptionsEditor({
  groups,
  cur,
  isFashion = false,
  onChange,
}: {
  groups: ProductOptionGroup[];
  cur: string;
  isFashion?: boolean;
  onChange: (next: ProductOptionGroup[]) => void;
}) {
  const [showFashionTools, setShowFashionTools] = useState(isFashion);
  const [customColor, setCustomColor] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupMulti, setNewGroupMulti] = useState(false);
  const [newGroupReq, setNewGroupReq] = useState(false);
  const [choiceInputs, setChoiceInputs] = useState<Record<number, { label: string; delta: string }>>({});

  const colorGroup = groups.find((g) => isColorGroupName(g.name));
  const sizeGroup = groups.find((g) => g.name.includes('قياس') || g.name.includes('مقاس'));

  function togglePresetChoice(groupName: string, label: string, required = true) {
    const clean = label.trim();
    if (!clean) return;
    const idx = groups.findIndex((g) =>
      groupName === 'اللون' ? isColorGroupName(g.name) : g.name === groupName,
    );
    if (idx === -1) {
      onChange([
        ...groups,
        { name: groupName, required, multi: false, choices: [{ label: clean, price_delta: 0 }] },
      ]);
      return;
    }
    const target = groups[idx]!;
    const exists = target.choices.some((c) => c.label === clean);
    const nextChoices = exists
      ? target.choices.filter((c) => c.label !== clean)
      : [...target.choices, { label: clean, price_delta: 0 }];

    if (nextChoices.length === 0) {
      onChange(groups.filter((_, i) => i !== idx));
    } else {
      onChange(groups.map((g, i) => (i === idx ? { ...g, choices: nextChoices } : g)));
    }
  }

  function addCustomColor() {
    const clean = customColor.trim();
    if (!clean) return;
    const already = colorGroup?.choices.some((c) => c.label === clean);
    if (!already) {
      togglePresetChoice('اللون', clean, true);
    }
    setCustomColor('');
  }

  function addGroup() {
    const clean = newGroupName.trim();
    if (!clean) return;
    if (groups.some((g) => g.name === clean)) return;
    onChange([...groups, { name: clean, multi: newGroupMulti, required: newGroupReq, choices: [] }]);
    setNewGroupName('');
    setNewGroupMulti(false);
    setNewGroupReq(false);
  }

  function removeGroup(idx: number) {
    onChange(groups.filter((_, i) => i !== idx));
  }

  function addChoice(gIdx: number) {
    const inp = choiceInputs[gIdx];
    const label = (inp?.label ?? '').trim();
    const delta = Math.max(0, Number(inp?.delta || '0') || 0);
    if (!label) return;
    const next = groups.map((g, i) => {
      if (i !== gIdx) return g;
      if (g.choices.some((c) => c.label === label)) return g;
      return { ...g, choices: [...g.choices, { label, price_delta: delta }] };
    });
    onChange(next);
    setChoiceInputs((prev) => ({ ...prev, [gIdx]: { label: '', delta: '' } }));
  }

  function removeChoice(gIdx: number, cIdx: number) {
    onChange(
      groups.map((g, i) =>
        i === gIdx ? { ...g, choices: g.choices.filter((_, j) => j !== cIdx) } : g,
      ),
    );
  }

  const showPresets = isFashion || showFashionTools;

  return (
    <div className="opt-editor-box">
      <div className="store-card__head">
        <strong style={{ fontSize: 14, color: 'var(--primary)' }}>
          {isFashion
            ? '🎨 الألوان والقياسات وخيارات القطعة'
            : '🧩 خيارات وإضافات المنتج (اختياري)'}
        </strong>
        {!isFashion && (
          <button
            type="button"
            className="pill-btn btn-sm"
            style={{ fontSize: 11.5, padding: '3px 9px' }}
            onClick={() => setShowFashionTools((v) => !v)}
          >
            {showFashionTools ? 'إخفاء الألوان' : '🎨 ألوان وقياسات'}
          </button>
        )}
      </div>

      {/* لوحة الألوان والقياسات السريعة لقسم الألبسة والأحذية */}
      {showPresets && (
        <div className="fashion-presets-box">
          <div>
            <span className="fashion-presets-label">🎨 اختر الألوان المتوفرة (بلمسة واحدة):</span>
            <div className="opt-choices-wrap">
              {FASHION_COLORS.map((sw) => {
                const active = Boolean(colorGroup?.choices.some((c) => c.label === sw.label));
                return (
                  <button
                    key={sw.label}
                    type="button"
                    className={active ? 'color-chip color-chip--active' : 'color-chip'}
                    onClick={() => togglePresetChoice('اللون', sw.label, true)}
                  >
                    <span
                      className={sw.light ? 'color-swatch-dot color-swatch-dot--light' : 'color-swatch-dot'}
                      style={{ background: sw.hex }}
                      aria-hidden="true"
                    />
                    <span>{sw.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="row" style={{ gap: 6, marginTop: 7 }}>
              <input
                className="auth-input"
                style={{ flex: 1, background: '#ffffff', padding: '6px 10px', fontSize: 13 }}
                placeholder="لون إضافي غير موجود (مثال: فيروزي، كاكي...)"
                value={customColor}
                onChange={(e) => setCustomColor(e.target.value)}
              />
              <button
                type="button"
                className="pill-btn btn-sm"
                onClick={addCustomColor}
                disabled={!customColor.trim()}
              >
                + لون
              </button>
            </div>
          </div>

          <div>
            <span className="fashion-presets-label">👕 قياسات الألبسة (اختياري):</span>
            <div className="opt-choices-wrap">
              {CLOTHING_SIZES.map((sz) => {
                const active = Boolean(sizeGroup?.choices.some((c) => c.label === sz));
                return (
                  <button
                    key={sz}
                    type="button"
                    className={active ? 'fashion-size-chip fashion-size-chip--active' : 'fashion-size-chip'}
                    onClick={() => togglePresetChoice('القياس', sz, true)}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="fashion-presets-label">👟 قياسات الأحذية (اختياري):</span>
            <div className="opt-choices-wrap">
              {SHOE_SIZES.map((sz) => {
                const active = Boolean(sizeGroup?.choices.some((c) => c.label === sz));
                return (
                  <button
                    key={sz}
                    type="button"
                    className={active ? 'fashion-size-chip fashion-size-chip--active' : 'fashion-size-chip'}
                    onClick={() => togglePresetChoice('القياس', sz, true)}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* عرض وتحرير كل المجموعات المضافة (الألوان، القياسات، أو أي خيار إضافي) */}
      {groups.map((g, gIdx) => {
        const curInp = choiceInputs[gIdx] ?? { label: '', delta: '' };
        const isCol = isColorGroupName(g.name);
        return (
          <div key={`${g.name}-${gIdx}`} className="opt-editor-group">
            <div className="store-card__head" style={{ marginBottom: 6 }}>
              <div>
                <strong style={{ fontSize: 13.5, color: 'var(--primary)' }}>
                  {isCol ? `🎨 ${g.name}` : g.name}
                </strong>{' '}
                <small className="auth-muted">
                  ({g.multi ? 'متعدد' : 'خيار واحد'}{g.required ? ' · مطلوب' : ''})
                </small>
              </div>
              <button
                type="button"
                className="danger-outline-btn btn-sm"
                style={{ padding: '3px 8px', fontSize: 12 }}
                onClick={() => removeGroup(gIdx)}
              >
                حذف
              </button>
            </div>

            {g.choices.length > 0 && (
              <div className="opt-choices-wrap" style={{ marginBottom: 6 }}>
                {g.choices.map((c, cIdx) => {
                  const sw = isCol ? findColorSwatch(c.label) : null;
                  return (
                    <span key={`${c.label}-${cIdx}`} className="badge" style={{ gap: 6 }}>
                      {sw && (
                        <span
                          className={sw.light ? 'color-swatch-dot color-swatch-dot--light' : 'color-swatch-dot'}
                          style={{ background: sw.hex, width: 12, height: 12 }}
                          aria-hidden="true"
                        />
                      )}
                      {c.label}
                      {c.price_delta > 0 ? ` (+${c.price_delta} ${cur})` : ''}
                      <button
                        type="button"
                        style={{ border: 0, background: 'none', color: '#c0392b', fontWeight: 800, cursor: 'pointer', padding: 0 }}
                        onClick={() => removeChoice(gIdx, cIdx)}
                        aria-label="حذف الخيار"
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            <div className="row" style={{ gap: 6 }}>
              <input
                className="auth-input"
                style={{ flex: 1.4, background: '#f5f5dc', padding: '7px 9px', fontSize: 13 }}
                placeholder={isCol ? 'إضافة لون آخر...' : 'اسم الخيار (مثال: كبير / جبنة)'}
                value={curInp.label}
                onChange={(e) =>
                  setChoiceInputs((p) => ({ ...p, [gIdx]: { ...curInp, label: e.target.value } }))
                }
              />
              <input
                className="auth-input auth-ltr"
                style={{ flex: 0.9, background: '#f5f5dc', padding: '7px 9px', fontSize: 13 }}
                type="number"
                min="0"
                placeholder={`+${cur}`}
                value={curInp.delta}
                onChange={(e) =>
                  setChoiceInputs((p) => ({ ...p, [gIdx]: { ...curInp, delta: e.target.value } }))
                }
              />
              <button
                type="button"
                className="pill-btn btn-sm"
                onClick={() => addChoice(gIdx)}
              >
                + خيار
              </button>
            </div>
          </div>
        );
      })}

      {/* إضافة مجموعة خيارات إضافية مخصّصة */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
        <div className="row" style={{ gap: 6 }}>
          <input
            className="auth-input"
            style={{ flex: 1, background: '#ffffff', padding: '8px 10px', fontSize: 13.5 }}
            placeholder={
              isFashion
                ? 'مجموعة إضافية (مثال: نوع القماش / التغليف)'
                : 'مجموعة جديدة (مثال: الحجم أو الإضافات)'
            }
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
          />
          <button type="button" className="pill-btn btn-sm" onClick={addGroup}>
            + مجموعة
          </button>
        </div>
        <div className="row" style={{ gap: 14, fontSize: 12.5 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={newGroupMulti}
              onChange={(e) => setNewGroupMulti(e.target.checked)}
              style={{ width: 15, height: 15, margin: 0 }}
            />
            السماح بأكثر من اختيار
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={newGroupReq}
              onChange={(e) => setNewGroupReq(e.target.checked)}
              style={{ width: 15, height: 15, margin: 0 }}
            />
            إلزامي
          </label>
        </div>
      </div>
    </div>
  );
}
