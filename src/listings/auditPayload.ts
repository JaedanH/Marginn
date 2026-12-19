/** Row the browser may insert into charity_audit_log. Actor columns are set by the database. */

export type AuditAction = 'approve' | 'price_change' | 'export' | 'delist' | 'role_change';

export interface AuditInsertRow {
  organisation_id: string;
  shop_id: string | null;
  action: AuditAction;
  subject: string;
  detail: string;
}

export function auditInsertPayload(input: {
  organisationId: string;
  shopId: string | null;
  action: AuditAction;
  subject: string;
  detail: string;
}): AuditInsertRow {
  return {
    organisation_id: input.organisationId,
    shop_id: input.shopId,
    action: input.action,
    subject: input.subject,
    detail: input.detail,
  };
}

export function isUuid(value: string | null | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
