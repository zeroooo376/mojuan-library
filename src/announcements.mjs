import { withTransaction } from './database.mjs';
import { notFound, unprocessable } from './errors.mjs';
import { logAudit } from './audit.mjs';

function mapAnnouncement(row) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    pinned: Boolean(row.pinned),
    createdBy: row.created_by,
    authorName: row.author_name || '墨卷图书馆',
    authorRole: row.author_role || 'system',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateAnnouncement(input, existing = null) {
  const title = String(input?.title ?? existing?.title ?? '').trim();
  const content = String(input?.content ?? existing?.content ?? '').trim();
  if (title.length < 2 || title.length > 120) throw unprocessable('公告标题长度需为 2–120 个字符');
  if (content.length < 1 || content.length > 3000) throw unprocessable('公告正文长度需为 1–3000 个字符');
  let pinned = existing ? Boolean(existing.pinned) : false;
  if (input?.pinned !== undefined) {
    if (typeof input.pinned !== 'boolean') throw unprocessable('置顶设置格式不正确');
    pinned = input.pinned;
  }
  return { title, content, pinned };
}

const SELECT = `
  SELECT a.*, u.name AS author_name, u.role AS author_role
  FROM announcements a LEFT JOIN users u ON u.id = a.created_by
`;

export function listAnnouncements(db, { limit = null } = {}) {
  const sql = `${SELECT} ORDER BY a.pinned DESC, a.created_at DESC, a.id DESC${limit ? ' LIMIT ?' : ''}`;
  const rows = limit ? db.prepare(sql).all(limit) : db.prepare(sql).all();
  return rows.map(mapAnnouncement);
}

export function getAnnouncement(db, id) {
  const row = db.prepare(`${SELECT} WHERE a.id = ?`).get(id);
  return row ? mapAnnouncement(row) : null;
}

export function createAnnouncement(db, actor, input, { clock, ip }) {
  const data = validateAnnouncement(input);
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    const result = db
      .prepare(
        `INSERT INTO announcements (title, content, pinned, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(data.title, data.content, data.pinned ? 1 : 0, actor.id, nowIso, nowIso);
    const id = Number(result.lastInsertRowid);
    logAudit(db, {
      actor,
      action: 'announcement.create',
      entity: 'announcement',
      entityId: id,
      detail: `发布公告《${data.title}》${data.pinned ? '（置顶）' : ''}`,
      ip,
      createdAt: nowIso,
    });
    return getAnnouncement(db, id);
  });
}

export function updateAnnouncement(db, actor, id, input, { clock, ip }) {
  const existing = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id);
  if (!existing) throw notFound('公告不存在');
  const data = validateAnnouncement(input, existing);
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    db.prepare(
      'UPDATE announcements SET title = ?, content = ?, pinned = ?, updated_at = ? WHERE id = ?',
    ).run(data.title, data.content, data.pinned ? 1 : 0, nowIso, id);
    logAudit(db, {
      actor,
      action: 'announcement.update',
      entity: 'announcement',
      entityId: id,
      detail: `更新公告《${data.title}》`,
      ip,
      createdAt: nowIso,
    });
    return getAnnouncement(db, id);
  });
}

export function deleteAnnouncement(db, actor, id, { clock, ip }) {
  const existing = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id);
  if (!existing) throw notFound('公告不存在');
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
    logAudit(db, {
      actor,
      action: 'announcement.delete',
      entity: 'announcement',
      entityId: id,
      detail: `删除公告《${existing.title}》`,
      ip,
      createdAt: nowIso,
    });
    return { id };
  });
}
