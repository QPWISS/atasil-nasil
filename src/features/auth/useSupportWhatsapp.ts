import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';

/** رقم واتساب الدعم من app_settings (contact_whatsapp)، أرقام فقط. */
export function useSupportWhatsapp(): string | null {
  const [number, setNumber] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getSupabase()
      .from('app_settings')
      .select('value')
      .eq('key', 'contact_whatsapp')
      .maybeSingle()
      .then(({ data }) => {
        const v: unknown = data?.value;
        if (active && typeof v === 'string') {
          const digits = v.replace(/\D/g, '');
          if (digits) setNumber(digits);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return number;
}
