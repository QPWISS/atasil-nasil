import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { isSuperAdmin } from '@/lib/roles';
import { sb, rows } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import {
  addDaysIso,
  fetchTodayDutyPharmacies,
  formatDutyDateAr,
  localTodayIso,
} from '@/lib/pharmacies';
import { useAction, useLoad } from '@/lib/useLoad';
import { ErrorBox, Loading } from '@/components/common';

interface PharmacyRow {
  id: string;
  name: string;
  phone: string;
  address: string;
  duty_hours?: string | null;
  is_on_duty: boolean;
  is_active: boolean;
  sort: number;
}

interface ScheduleRow {
  id: string;
  pharmacy_id: string;
  duty_date: string;
  duty_hours: string;
}

export function AdminPharmacies() {
  const { account } = useAuth();
  const actorName = account?.fullName || account?.phone || 'مدير النظام';
  const superAdmin = account ? isSuperAdmin(account.roles) : false;
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [dutyHours, setDutyHours] = useState('9:30 م - 3:30 ص');

  const [editing, setEditing] = useState<PharmacyRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editHours, setEditHours] = useState('');

  // جدول المناوبة اليومي
  const [schedModalOpen, setSchedModalOpen] = useState(false);
  const [editingSched, setEditingSched] = useState<ScheduleRow | null>(null);
  const [schedPharmacyId, setSchedPharmacyId] = useState('');
  const [schedDate, setSchedDate] = useState(localTodayIso());
  const [schedHours, setSchedHours] = useState('9:30 م - 3:30 ص');

  const [genOpen, setGenOpen] = useState(false);
  const [genStartDate, setGenStartDate] = useState(localTodayIso());
  const [genDays, setGenDays] = useState('14');
  const [genHours, setGenHours] = useState('9:30 م - 3:30 ص');

  const [allHoursOpen, setAllHoursOpen] = useState(false);
  const [allHoursVal, setAllHoursVal] = useState('9:30 م - 3:30 ص');
  const [schedMsg, setSchedMsg] = useState('');

  const act = useAction();

  const q = useLoad(
    async () =>
      rows<PharmacyRow>(
        await sb()
          .from('pharmacies')
          .select('*')
          .order('sort', { ascending: true })
          .order('created_at', { ascending: true }),
      ),
    [],
  );

  const todayQ = useLoad(() => fetchTodayDutyPharmacies(), []);

  const schedQ = useLoad(
    async () => {
      const res = await sb()
        .from('pharmacy_schedules')
        .select('id, pharmacy_id, duty_date, duty_hours')
        .gte('duty_date', localTodayIso())
        .order('duty_date', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(60);
      if (res.error) return [];
      return (res.data ?? []) as ScheduleRow[];
    },
    [],
  );

  const list = q.data ?? [];
  const pharmaMap = new Map(list.map((p) => [p.id, p]));
  const todayList = todayQ.data ?? [];
  const schedules = schedQ.data ?? [];

  async function reloadAll() {
    await Promise.all([q.reload(), todayQ.reload(), schedQ.reload()]);
  }

  async function addPharmacy(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      if (!name.trim()) throw new Error('اكتب اسم الصيدلية.');
      const nextSort = list.length > 0 ? Math.max(...list.map((x) => x.sort ?? 0)) + 1 : 0;
      const { error } = await sb().from('pharmacies').insert({
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        duty_hours: dutyHours.trim() || '9:30 م - 3:30 ص',
        is_on_duty: false,
        is_active: true,
        sort: nextSort,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'create_pharmacy',
        entityType: 'pharmacies',
        details: { name: name.trim() },
      });
      setName('');
      setPhone('');
      setAddress('');
      setDutyHours('9:30 م - 3:30 ص');
      setShowAdd(false);
    });
    if (ok) await reloadAll();
  }

  function openEdit(p: PharmacyRow) {
    setEditing(p);
    setEditName(p.name);
    setEditPhone(p.phone || '');
    setEditAddress(p.address || '');
    setEditHours(p.duty_hours || '9:30 م - 3:30 ص');
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const ok = await act.run(async () => {
      if (!editName.trim()) throw new Error('اكتب اسم الصيدلية.');
      const { error } = await sb()
        .from('pharmacies')
        .update({
          name: editName.trim(),
          phone: editPhone.trim(),
          address: editAddress.trim(),
          duty_hours: editHours.trim() || '9:30 م - 3:30 ص',
        })
        .eq('id', editing.id);
      if (error) throw error;
      setEditing(null);
    });
    if (ok) await reloadAll();
  }

  async function toggleDuty(p: PharmacyRow) {
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('pharmacies')
        .update({ is_on_duty: !p.is_on_duty })
        .eq('id', p.id);
      if (error) throw error;
    });
    if (ok) await reloadAll();
  }

  async function move(idx: number, dir: -1 | 1) {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= list.length) return;
    const a = list[idx];
    const b = list[swapIdx];
    if (!a || !b) return;
    const ok = await act.run(async () => {
      const sortA = a.sort === b.sort ? idx : a.sort;
      const sortB = a.sort === b.sort ? swapIdx : b.sort;
      const r1 = await sb().from('pharmacies').update({ sort: sortB }).eq('id', a.id);
      if (r1.error) throw r1.error;
      const r2 = await sb().from('pharmacies').update({ sort: sortA }).eq('id', b.id);
      if (r2.error) throw r2.error;
    });
    if (ok) await reloadAll();
  }

  async function removePharmacy(p: PharmacyRow) {
    if (!window.confirm(`حذف «${p.name}» نهائياً؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('pharmacies').delete().eq('id', p.id);
      if (error) throw error;
    });
    if (ok) await reloadAll();
  }

  // --- دوال جدول المناوبة ---
  function openNewSchedule() {
    setEditingSched(null);
    setSchedPharmacyId(list[0]?.id ?? '');
    setSchedDate(localTodayIso());
    setSchedHours('9:30 م - 3:30 ص');
    setSchedModalOpen(true);
  }

  function openEditSchedule(s: ScheduleRow) {
    setEditingSched(s);
    setSchedPharmacyId(s.pharmacy_id);
    setSchedDate(s.duty_date);
    setSchedHours(s.duty_hours || '9:30 م - 3:30 ص');
    setSchedModalOpen(true);
  }

  async function saveSchedule(e: FormEvent) {
    e.preventDefault();
    setSchedMsg('');
    const ok = await act.run(async () => {
      if (!schedPharmacyId) throw new Error('اختر الصيدلية.');
      if (!schedDate) throw new Error('اختر تاريخ المناوبة.');
      if (editingSched) {
        const { error } = await sb()
          .from('pharmacy_schedules')
          .update({
            pharmacy_id: schedPharmacyId,
            duty_date: schedDate,
            duty_hours: schedHours.trim() || '9:30 م - 3:30 ص',
          })
          .eq('id', editingSched.id);
        if (error) throw error;
      } else {
        const { error } = await sb().from('pharmacy_schedules').insert({
          pharmacy_id: schedPharmacyId,
          duty_date: schedDate,
          duty_hours: schedHours.trim() || '9:30 م - 3:30 ص',
        });
        if (error) throw error;
      }
      setSchedModalOpen(false);
    });
    if (ok) await reloadAll();
  }

  async function removeSchedule(s: ScheduleRow) {
    if (!window.confirm('حذف هذه المناوبة من الجدول؟')) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('pharmacy_schedules').delete().eq('id', s.id);
      if (error) throw error;
    });
    if (ok) await reloadAll();
  }

  async function generateByOrder(e: FormEvent) {
    e.preventDefault();
    setSchedMsg('');
    const ok = await act.run(async () => {
      const activeList = list.filter((p) => p.is_active);
      if (activeList.length === 0) throw new Error('أضف صيدليات أولاً قبل توليد الجدول.');
      const daysCount = Math.min(60, Math.max(1, Math.round(Number(genDays) || 14)));
      const endIso = addDaysIso(genStartDate, daysCount - 1);

      // حذف المناوبات الموجودة ضمن نفس الفترة لتجنب التكرار
      const delRes = await sb()
        .from('pharmacy_schedules')
        .delete()
        .gte('duty_date', genStartDate)
        .lte('duty_date', endIso);
      if (delRes.error) throw delRes.error;

      const toInsert = Array.from({ length: daysCount }, (_, i) => {
        const ph = activeList[i % activeList.length]!;
        return {
          pharmacy_id: ph.id,
          duty_date: addDaysIso(genStartDate, i),
          duty_hours: genHours.trim() || ph.duty_hours || '9:30 م - 3:30 ص',
        };
      });

      const insRes = await sb().from('pharmacy_schedules').insert(toInsert);
      if (insRes.error) throw insRes.error;

      setGenOpen(false);
      setSchedMsg(`تم توليد جدول المناوبة لـ ${daysCount} يوماً بالترتيب ✓`);
    });
    if (ok) await reloadAll();
  }

  async function applyHoursToAll(e: FormEvent) {
    e.preventDefault();
    setSchedMsg('');
    const ok = await act.run(async () => {
      const clean = allHoursVal.trim();
      if (!clean) throw new Error('اكتب التوقيت.');
      const r1 = await sb()
        .from('pharmacy_schedules')
        .update({ duty_hours: clean })
        .gte('duty_date', localTodayIso());
      if (r1.error) throw r1.error;
      const r2 = await sb()
        .from('pharmacies')
        .update({ duty_hours: clean })
        .eq('is_active', true);
      if (r2.error) throw r2.error;
      setAllHoursOpen(false);
      setSchedMsg(`تم تعميم التوقيت (${clean}) على كل المناوبات ✓`);
    });
    if (ok) await reloadAll();
  }

  if (!superAdmin) {
    return (
      <div className="page">
        <ErrorBox message="إدارة وتعديل الصيدليات المناوبة مخصصة للمدير العام فقط." />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="sec-title" style={{ marginTop: 0 }}>
        <span>🩺 الصيدلية المناوبة اليوم</span>
      </div>

      {todayList.length === 0 ? (
        <div className="empty-box">لم تُحدد أي صيدلية مناوبة اليوم.</div>
      ) : (
        todayList.map((p, idx) => (
          <div key={`${p.id}-${idx}`} className="admin-list-card">
            <strong style={{ display: 'block', fontSize: 17, color: 'var(--primary)' }}>
              {p.name}
            </strong>
            {p.address && (
              <p className="auth-muted" style={{ margin: '4px 0 10px', fontSize: 13 }}>
                📍 {p.address}
              </p>
            )}
            <div className={idx === 0 ? 'duty-time-bar duty-time-bar--primary' : 'duty-time-bar'}>
              {idx === 0 ? `• مناوبة الآن · ${p.duty_hours}` : `🕒 ${p.duty_hours}`}
            </div>
          </div>
        ))
      )}

      {/* قائمة الصيدليات وترتيبها */}
      <div className="sec-title">
        <span>الصيدليات</span>
      </div>

      <button
        type="button"
        className="sky-pill-btn"
        style={{ width: '100%', padding: '12px 16px', fontSize: 16 }}
        onClick={() => setShowAdd((v) => !v)}
      >
        {showAdd ? 'إغلاق النموذج' : '+ إضافة صيدلية'}
      </button>

      {showAdd && (
        <form className="admin-list-card auth-form" onSubmit={(e) => void addPharmacy(e)}>
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="اسم الصيدلية (مثال: صيدلية قجة)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="العنوان (مثال: الحي الشمالي - طريق المدارس)"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <input
            className="auth-input auth-ltr"
            style={{ background: '#f5f5dc' }}
            type="tel"
            placeholder="رقم الهاتف (اختياري)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="أوقات المناوبة (مثال: 9:30 م - 3:30 ص)"
            value={dutyHours}
            onChange={(e) => setDutyHours(e.target.value)}
          />
          <button type="submit" className="sky-pill-btn" disabled={act.busy}>
            حفظ الصيدلية
          </button>
        </form>
      )}

      {q.loading && <Loading />}
      <ErrorBox message={q.error ?? act.error} />

      {list.map((p, idx) => (
        <div key={p.id} className="admin-list-card">
          <div className="store-card__head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="admin-store-row__icon">💊</div>
              <div>
                <strong style={{ fontSize: 16, color: 'var(--primary)' }}>{p.name}</strong>
                {p.address && (
                  <div className="auth-muted" style={{ fontSize: 12, marginTop: 2 }}>
                    📍 {p.address}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              className={p.is_on_duty ? 'store-pill store-pill--open' : 'store-pill store-pill--closed'}
              style={{ border: 0, cursor: 'pointer', fontFamily: 'inherit' }}
              disabled={act.busy}
              onClick={() => void toggleDuty(p)}
            >
              {p.is_on_duty ? '✓ مناوبة' : 'مناوبة'}
            </button>
          </div>

          <div className="icon-actions-row" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="sq-icon-btn"
              disabled={act.busy || idx === 0}
              onClick={() => void move(idx, -1)}
              aria-label="أعلى"
            >
              ↑
            </button>
            <button
              type="button"
              className="sq-icon-btn"
              disabled={act.busy || idx === list.length - 1}
              onClick={() => void move(idx, 1)}
              aria-label="أسفل"
            >
              ↓
            </button>
            <button
              type="button"
              className="pill-btn"
              style={{ padding: '7px 16px' }}
              disabled={act.busy}
              onClick={() => openEdit(p)}
            >
              ✏️ تعديل
            </button>
            <button
              type="button"
              className="sq-icon-btn sq-icon-btn--danger"
              disabled={act.busy}
              onClick={() => void removePharmacy(p)}
              aria-label="حذف"
            >
              🗑️
            </button>
          </div>
        </div>
      ))}

      {/* ===== قسم جدول المناوبة (مطابق للصورة) ===== */}
      <div className="sec-title">
        <span>جدول المناوبة</span>
      </div>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="sky-pill-btn" onClick={openNewSchedule}>
          + مناوبة ليوم
        </button>
        <button type="button" className="pill-btn" onClick={() => setGenOpen(true)}>
          ⚙️ توليد جدول بالترتيب
        </button>
        <button type="button" className="pill-btn" onClick={() => setAllHoursOpen(true)}>
          ⏱️ توقيت لكل المناوبات
        </button>
      </div>

      {schedMsg && (
        <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>
          {schedMsg}
        </p>
      )}

      {schedules.length === 0 ? (
        <div className="empty-box">لا يوجد جدول مناوبات قادم. اضغط «⚙️ توليد جدول بالترتيب» أو «+ مناوبة ليوم».</div>
      ) : (
        schedules.map((s) => {
          const ph = pharmaMap.get(s.pharmacy_id);
          return (
            <div key={s.id} className="admin-list-card">
              <div className="store-card__head">
                <div>
                  <strong style={{ display: 'block', fontSize: 16, color: 'var(--primary)' }}>
                    {ph?.name ?? 'صيدلية'}
                  </strong>
                  <span className="auth-muted" style={{ fontSize: 13 }}>
                    {formatDutyDateAr(s.duty_date)} · {s.duty_hours}
                  </span>
                </div>
                <div className="icon-actions-row">
                  <button
                    type="button"
                    className="sq-icon-btn"
                    onClick={() => openEditSchedule(s)}
                    aria-label="تعديل"
                  >
                    ✏️
                  </button>
                  <button
                    type="button"
                    className="sq-icon-btn sq-icon-btn--danger"
                    disabled={act.busy}
                    onClick={() => void removeSchedule(s)}
                    aria-label="حذف"
                  >
                    🗑️
                  </button>
                </div>
              </div>
            </div>
          );
        })
      )}

      {/* نافذة تعديل الصيدلية */}
      {editing && (
        <div className="sheet-backdrop" onClick={() => setEditing(null)}>
          <form
            className="sheet-panel auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void saveEdit(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>تعديل الصيدلية</h3>
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="اسم الصيدلية"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="العنوان"
              value={editAddress}
              onChange={(e) => setEditAddress(e.target.value)}
            />
            <input
              className="auth-input auth-ltr"
              style={{ background: '#f5f5dc' }}
              placeholder="رقم الهاتف"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
            />
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="ساعات المناوبة"
              value={editHours}
              onChange={(e) => setEditHours(e.target.value)}
            />
            <div className="row">
              <button type="submit" className="sky-pill-btn" style={{ flex: 1 }} disabled={act.busy}>
                حفظ
              </button>
              <button type="button" className="pill-btn" onClick={() => setEditing(null)}>
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* نافذة إضافة / تعديل مناوبة ليوم */}
      {schedModalOpen && (
        <div className="sheet-backdrop" onClick={() => setSchedModalOpen(false)}>
          <form
            className="sheet-panel auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void saveSchedule(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>
              {editingSched ? 'تعديل مناوبة يوم' : '+ مناوبة ليوم'}
            </h3>
            <select
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              value={schedPharmacyId}
              onChange={(e) => setSchedPharmacyId(e.target.value)}
            >
              <option value="">اختر الصيدلية…</option>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input
              className="auth-input auth-ltr"
              style={{ background: '#f5f5dc' }}
              type="date"
              value={schedDate}
              onChange={(e) => setSchedDate(e.target.value)}
            />
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="توقيت المناوبة (مثال: 9:30 م - 3:30 ص)"
              value={schedHours}
              onChange={(e) => setSchedHours(e.target.value)}
            />
            <div className="row">
              <button type="submit" className="sky-pill-btn" style={{ flex: 1 }} disabled={act.busy}>
                حفظ
              </button>
              <button type="button" className="pill-btn" onClick={() => setSchedModalOpen(false)}>
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* نافذة توليد جدول بالترتيب */}
      {genOpen && (
        <div className="sheet-backdrop" onClick={() => setGenOpen(false)}>
          <form
            className="sheet-panel auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void generateByOrder(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>⚙️ توليد جدول بالترتيب</h3>
            <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>
              يوزّع الصيدليات تلقائياً حسب ترتيبها الحالي في القائمة يومياً.
            </p>
            <label className="auth-label" style={{ margin: 0 }}>
              تاريخ البداية
              <input
                className="auth-input auth-ltr"
                style={{ background: '#f5f5dc' }}
                type="date"
                value={genStartDate}
                onChange={(e) => setGenStartDate(e.target.value)}
              />
            </label>
            <label className="auth-label" style={{ margin: 0 }}>
              عدد الأيام (1 – 60)
              <input
                className="auth-input auth-ltr"
                style={{ background: '#f5f5dc' }}
                type="number"
                min="1"
                max="60"
                value={genDays}
                onChange={(e) => setGenDays(e.target.value)}
              />
            </label>
            <label className="auth-label" style={{ margin: 0 }}>
              توقيت المناوبة
              <input
                className="auth-input"
                style={{ background: '#f5f5dc' }}
                value={genHours}
                onChange={(e) => setGenHours(e.target.value)}
              />
            </label>
            <div className="row">
              <button type="submit" className="sky-pill-btn" style={{ flex: 1 }} disabled={act.busy}>
                توليد الجدول
              </button>
              <button type="button" className="pill-btn" onClick={() => setGenOpen(false)}>
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* نافذة تعميم توقيت لكل المناوبات */}
      {allHoursOpen && (
        <div className="sheet-backdrop" onClick={() => setAllHoursOpen(false)}>
          <form
            className="sheet-panel auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void applyHoursToAll(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>⏱️ توقيت لكل المناوبات</h3>
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="مثال: 9:30 م - 3:30 ص"
              value={allHoursVal}
              onChange={(e) => setAllHoursVal(e.target.value)}
            />
            <div className="row">
              <button type="submit" className="sky-pill-btn" style={{ flex: 1 }} disabled={act.busy}>
                تعميم على الكل
              </button>
              <button type="button" className="pill-btn" onClick={() => setAllHoursOpen(false)}>
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
