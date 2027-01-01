export function createNotification(
  db,
  { userId, type = 'info', title, message, link = '', createdAt, isRead = 0 },
) {
  if (!userId) return null;
  const result = db
    .prepare(
      `INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(userId, type, title, message, link, isRead ? 1 : 0, createdAt || new Date().toISOString());
  return Number(result.lastInsertRowid);
}

export function notifyStaff(db, payload) {
  const staff = db
    .prepare("SELECT id FROM users WHERE role IN ('admin', 'librarian') AND status = 'active'")
    .all();
  for (const member of staff) {
    createNotification(db, { ...payload, userId: member.id });
  }
}

export function mapNotification(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    message: row.message,
    link: row.link,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
  };
}
