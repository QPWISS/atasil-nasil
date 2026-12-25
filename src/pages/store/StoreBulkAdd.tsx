import { useState, type FormEvent } from 'react';
import { sb } from '@/lib/api';
import { useAction } from '@/lib/useLoad';
import { ErrorBox } from '@/components/common';

export function StoreBulkAdd({
  storeId,
  sections = [],
}: {
  storeId: string;
  sections?: string[];
}) {
  const [text, setText] = useState('');
  const [section, setSection] = useState('');
  const [doneMsg, setDoneMsg] = useState('');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setDoneMsg('');
    await act.run(async () => {
      const lines = text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) throw new Error('اكتب منتجاً واحداً على الأقل.');

      const items = lines.map((line, idx) => {
        const parts = line.split('|').map((p) => p.trim());
        const name = parts[0] ?? '';
        const price = Number(parts[1] ?? '');
        const description = parts[2] ?? '';
        if (!name || !Number.isFinite(price) || price < 0) {
          throw new Error(`خطأ بالسطر ${idx + 1}: اكتب الصيغة (اسم المنتج | السعر | الوصف)`);
        }
        return {
          store_id: storeId,
          name,
          price,
          description: description || null,
          section_name: section.trim() || null,
          is_available: true,
        };
      });

      const { error } = await sb().from('products').insert(items);
      if (error) throw error;
      setText('');
      setDoneMsg(`تمت إضافة ${items.length} منتج بنجاح ✓`);
    });
  }

  return (
    <form className="admin-list-card auth-form" onSubmit={(e) => void submit(e)}>
      <strong style={{ fontSize: 16, color: 'var(--primary)' }}>📋 إضافة منتجات بالجملة (لصق أسعار)</strong>
      <p className="auth-muted" style={{ fontSize: 13, margin: 0 }}>
        اكتب كل منتج بسطر منفصل بالصيغة: <strong>اسم المنتج | السعر (ل.س) | الوصف (اختياري)</strong>
      </p>
      {sections.length > 0 && (
        <select
          className="auth-input"
          style={{ background: '#f5f5dc' }}
          value={section}
          onChange={(e) => setSection(e.target.value)}
        >
          <option value="">إضافة بدون قسم داخلي</option>
          {sections.map((sec) => (
            <option key={sec} value={sec}>
              إضافة ضمن قسم: {sec}
            </option>
          ))}
        </select>
      )}
      <textarea
        className="auth-input"
        style={{ background: '#f5f5dc' }}
        rows={7}
        placeholder={'شاورما عربي | 35000 | مع بطاطا وثومية\nفروج مشوي | 85000\nكولا | 10000'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <ErrorBox message={act.error} />
      {doneMsg && <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>{doneMsg}</p>}
      <button type="submit" className="sky-pill-btn" style={{ padding: '11px 16px' }} disabled={act.busy}>
        {act.busy ? 'جارٍ الإضافة…' : 'إضافة كل المنتجات'}
      </button>
    </form>
  );
}
