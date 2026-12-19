import { supabase } from '../supabaseClient';
import { auditInsertPayload, isUuid, type AuditAction } from './auditPayload.ts';

/** Persist an audit event. The database stamps actor_user_id and actor_name. */
export async function writeAuditLog(input: {
  organisationId: string;
  shopId: string | null;
  action: AuditAction;
  subject: string;
  detail: string;
}): Promise<void> {
  if (!isUuid(input.organisationId)) return;
  const shopId = input.shopId && isUuid(input.shopId) ? input.shopId : null;
  const { error } = await supabase.from('charity_audit_log').insert(
    auditInsertPayload({
      organisationId: input.organisationId,
      shopId,
      action: input.action,
      subject: input.subject,
      detail: input.detail,
    }),
  );
  if (error) console.warn('[audit]', error.message);
}
