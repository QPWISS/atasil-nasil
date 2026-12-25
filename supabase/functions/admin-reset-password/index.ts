// Supabase Edge Function: admin-reset-password
// الصق هذا الكود في لوحة Supabase -> Edge Functions -> Create a new function باسم: admin-reset-password
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function normalizePhone(raw: string): string {
  const map: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  };
  let digits = raw.replace(/[٠-٩]/g, (d) => map[d] ?? d).replace(/\D/g, '');
  if (digits.startsWith('00963')) digits = '0' + digits.slice(5);
  else if (digits.startsWith('963') && digits.length >= 12) digits = '0' + digits.slice(3);
  return digits;
}

function generateTempPassword(): string {
  const num = Math.floor(100000 + Math.random() * 900000);
  return String(num);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !serviceRoleKey) {
      return json({ error: 'إعدادات السيرفر غير مكتملة.' }, 500);
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      return json({ error: 'غير مصرح لك بهذه العملية.' }, 401);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerData, error: callerErr } = await admin.auth.getUser(jwt);
    if (callerErr || !callerData?.user) {
      return json({ error: 'الجلسة غير صالحة. أعد تسجيل الدخول.' }, 401);
    }

    const callerId = callerData.user.id;
    const { data: callerRoles } = await admin
      .from('user_roles')
      .select('role')
      .eq('user_id', callerId);

    const roleList = (callerRoles ?? []).map((r: { role: string }) => r.role);
    const isCallerAdmin = roleList.includes('admin') || roleList.includes('super_admin');
    if (!isCallerAdmin) {
      return json({ error: 'هذه الميزة مخصصة للمدير فقط.' }, 403);
    }

    const payload = (await req.json().catch(() => ({}))) as { phone?: string };
    const phone = normalizePhone(String(payload.phone ?? ''));
    if (!phone || phone.length < 9) {
      return json({ error: 'رقم الهاتف غير صحيح.' }, 400);
    }

    const { data: target, error: findErr } = await admin
      .from('profiles')
      .select('id, full_name, phone')
      .eq('phone', phone)
      .maybeSingle();

    if (findErr || !target) {
      return json({ error: 'لم يتم العثور على مستخدم مسجّل بهذا الرقم.' }, 404);
    }

    const { data: targetRoles } = await admin
      .from('user_roles')
      .select('role')
      .eq('user_id', target.id);

    const targetIsSuper = (targetRoles ?? []).some(
      (r: { role: string }) => r.role === 'super_admin',
    );
    if (targetIsSuper) {
      return json({ error: 'لا يمكن إعادة تعيين كلمة سر المدير العام من هنا.' }, 403);
    }

    const tempPassword = generateTempPassword();
    const { error: updErr } = await admin.auth.admin.updateUserById(target.id, {
      password: tempPassword,
    });
    if (updErr) {
      return json({ error: `تعذّر تحديث كلمة السر: ${updErr.message}` }, 500);
    }

    await admin
      .from('profiles')
      .update({ must_change_password: true })
      .eq('id', target.id);

    return json({
      ok: true,
      full_name: target.full_name || 'مستخدم',
      phone: target.phone,
      temp_password: tempPassword,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'خطأ غير متوقع.';
    return json({ error: msg }, 500);
  }
});
