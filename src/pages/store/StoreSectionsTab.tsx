import { useEffect, useState, type FormEvent } from 'react';
import { sb, rows } from '@/lib/api';
import { useAction, useLoad } from '@/lib/useLoad';
import type { Store } from '@/lib/types';
import { ErrorBox } from '@/components/common';

export function StoreSectionsTab({
  store,
  onSaved,
}: {
  store: Store;
  onSaved: () => Promise<void>;
}) {
  const [sections, setSections] = useState<string[]>(
    Array.isArray(store.menu_sections) ? store.menu_sections : [],
  );
  const [newSec, setNewSec] = useState('');
  const [toast, setToast] = useState('');
  const act = useAction();

  useEffect(() => {
    setSections(Array.isArray(store.menu_sections) ? store.menu_sections : []);
  }, [store.id, store.menu_sections]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(t);
  }, [toast]);

  const prodQ = useLoad(
    async () =>
      rows<{ id: string; section_name: string | null }>(
        await sb().from('products').select('id, section_name').eq('store_id', store.id),
      ),
    [store.id],
  );

  const prods = prodQ.data ?? [];
  const countMap = new Map<string, number>();
  let uncatCount = 0;
  for (const p of prods) {
    const s = (p.section_name ?? '').trim();
    if (!s) uncatCount += 1;
    else countMap.set(s, (countMap.get(s) ?? 0) + 1);
  }

  async function persistSections(next: string[], msg: string) {
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('update_store_profile_by_staff', {
        p_store_id: store.id,
        p_working_hours: store.working_hours ?? null,
        p_menu_sections: next,
        p_offer_text: store.offer_text ?? null,
      });
      if (error) throw error;
    });
    if (ok) {
      setSections(next);
      setToast(msg);
      await onSaved();
      await prodQ.reload();
    }
  }

  async function addSection(e: FormEvent) {
    e.preventDefault();
    const clean = newSec.trim();
    if (!clean) return;
    if (sections.includes(clean)) {
      setNewSec('');
      return;
    }
    await persistSections([...sections, clean], 'تمت إضافة القسم ✓');
    setNewSec('');
  }

  async function move(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    const tmp = next[idx]!;
    next[idx] = next[target]!;
    next[target] = tmp;
    await persistSections(next, 'تم تحديث الترتيب ✓');
  }

  async function rename(idx: number) {
    const oldName = sections[idx]!;
    const nextName = window.prompt('الاسم الجديد للقسم:', oldName)?.trim();
    if (!nextName || nextName === oldName) return;
    const next = sections.map((s, i) => (i === idx ? nextName : s));
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('update_store_profile_by_staff', {
        p_store_id: store.id,
        p_working_hours: store.working_hours ?? null,
        p_menu_sections: next,
        p_offer_text: store.offer_text ?? null,
      });
      if (error) throw error;
      await sb()
        .from('products')
        .update({ section_name: nextName })
        .eq('store_id', store.id)
        .eq('section_name', oldName);
    });
    if (ok) {
      setSections(next);
      setToast('تم تعديل اسم القسم ✓');
      await onSaved();
      await prodQ.reload();
    }
  }

  async function remove(idx: number) {
    const oldName = sections[idx]!;
    if (!window.confirm(`حذف قسم «${oldName}»؟ (ستبقى المنتجات موجودة بدون قسم)`)) return;
    const next = sections.filter((_, i) => i !== idx);
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('update_store_profile_by_staff', {
        p_store_id: store.id,
        p_working_hours: store.working_hours ?? null,
        p_menu_sections: next,
        p_offer_text: store.offer_text ?? null,
      });
      if (error) throw error;
      await sb()
        .from('products')
        .update({ section_name: null })
        .eq('store_id', store.id)
        .eq('section_name', oldName);
    });
    if (ok) {
      setSections(next);
      setToast('تم حذف القسم');
      await onSaved();
      await prodQ.reload();
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 className="store-sec-heading">الأقسام</h2>
      <p className="auth-muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6 }}>
        الأقسام تنظّم منتجاتك أمام الزبون (مثل: وجبات، ساندويش، فروج، مناسف).
      </p>

      <ErrorBox message={act.error} />

      {sections.length === 0 && uncatCount > 0 && (
        <div className="store-sec-card">
          <div>
            <strong style={{ color: 'var(--primary)', fontSize: 16 }}>المنتجات</strong>
            <div className="auth-muted" style={{ fontSize: 13 }}>{uncatCount} منتج</div>
          </div>
          <span className="badge">افتراضي</span>
        </div>
      )}

      {sections.map((sec, idx) => (
        <div key={sec} className="store-sec-card">
          <div>
            <strong style={{ color: 'var(--primary)', fontSize: 16 }}>{sec}</strong>
            <div className="auth-muted" style={{ fontSize: 13 }}>
              {countMap.get(sec) ?? 0} منتج
            </div>
          </div>
          <div className="store-sec-card__btns">
            <button
              type="button"
              className="sq-icon-outline sq-icon-outline--soft"
              disabled={act.busy || idx === 0}
              aria-label="تحريك للأعلى"
              onClick={() => void move(idx, -1)}
            >
              ↑
            </button>
            <button
              type="button"
              className="sq-icon-outline sq-icon-outline--soft"
              disabled={act.busy || idx === sections.length - 1}
              aria-label="تحريك للأسفل"
              onClick={() => void move(idx, 1)}
            >
              ↓
            </button>
            <button
              type="button"
              className="sq-icon-outline"
              disabled={act.busy}
              aria-label={`تعديل ${sec}`}
              onClick={() => void rename(idx)}
            >
              ✏️
            </button>
            <button
              type="button"
              className="sq-icon-outline sq-icon-outline--danger"
              disabled={act.busy}
              aria-label={`حذف ${sec}`}
              onClick={() => void remove(idx)}
            >
              🗑️
            </button>
          </div>
        </div>
      ))}

      <form className="admin-list-card auth-form" onSubmit={(e) => void addSection(e)}>
        <input
          className="auth-input"
          style={{ background: '#f5f5dc' }}
          placeholder="اسم القسم الجديد"
          value={newSec}
          onChange={(e) => setNewSec(e.target.value)}
        />
        <button
          type="submit"
          className="sky-pill-btn"
          style={{ width: '100%', padding: '12px 16px', fontSize: 16 }}
          disabled={act.busy || !newSec.trim()}
        >
          + إضافة قسم
        </button>
      </form>

      {toast && (
        <div className="mare-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
