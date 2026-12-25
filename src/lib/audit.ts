import { sb } from '@/lib/api';

export interface AuditLogEntry {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export async function logAudit(params: {
  actorName?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await sb().from('audit_logs').insert({
      actor_name: params.actorName ?? null,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      details: params.details ?? {},
    });
  } catch {
    // لا نوقف العملية الأساسية إذا فشل تسجيل السجل
  }
}
