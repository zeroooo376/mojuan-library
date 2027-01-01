export const SYSTEM_ACTOR = Object.freeze({
  id: null,
  name: '系统',
  role: 'system',
});

export function logAudit(db, { actor, action, entity, entityId = null, detail = '', ip = '', createdAt }) {
  const who = actor || SYSTEM_ACTOR;
  const result = db
    .prepare(
      `INSERT INTO audit_logs (actor_id, actor_name, actor_role, action, entity, entity_id, detail, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      who.id ?? null,
      who.name || '未知',
      who.role || 'system',
      action,
      entity,
      entityId === null || entityId === undefined ? null : String(entityId),
      detail,
      ip || '',
      createdAt || new Date().toISOString(),
    );
  return Number(result.lastInsertRowid);
}

export function mapAudit(row) {
  return {
    id: row.id,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    action: row.action,
    entity: row.entity,
    entityId: row.entity_id,
    detail: row.detail,
    ip: row.ip,
    createdAt: row.created_at,
  };
}
