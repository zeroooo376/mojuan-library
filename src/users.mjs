import { withTransaction } from './database.mjs';
import { badRequest, conflict, notFound, unprocessable } from './errors.mjs';
import { ROLE_LABELS, ROLES } from './constants.mjs';
import {
  hashPassword,
  isValidEmail,
  isValidUsername,
  validatePassword,
  verifyPassword,
} from './security.mjs';
import { logAudit } from './audit.mjs';
import { createNotification, notifyStaff } from './notifications.mjs';

const SESSION_DAYS = 7;

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeName(value) {
  const name = clean(value);
  if (name.length < 2 || name.length > 30) {
    throw unprocessable('姓名长度需为 2–30 个字符');
  }
  return name;
}

function normalizeEmail(value) {
  const email = clean(value).toLowerCase();
  if (!isValidEmail(email)) throw unprocessable('邮箱格式不正确');
  return email;
}

function normalizePhone(value) {
  const phone = clean(value);
  if (!phone) return '';
  if (!/^[0-9+\-() ]{5,20}$/.test(phone)) {
    throw unprocessable('联系电话格式不正确，请填写 5–20 位数字或常见分隔符');
  }
  return phone;
}

function normalizeUsername(value) {
  const username = clean(value);
  if (!isValidUsername(username)) {
    throw unprocessable('用户名需为 3–20 位字母、数字或下划线');
  }
  return username;
}

function normalizeRole(value) {
  if (!ROLES.includes(value)) throw unprocessable('账号角色不正确');
  return value;
}

export function mapUser(row, stats = {}) {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    cardNumber: row.card_number || null,
    status: row.status,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at || null,
    activeLoans: stats.activeLoans ?? row.active_loans ?? 0,
    overdueLoans: stats.overdueLoans ?? row.overdue_loans ?? 0,
    unpaidFinesCents: stats.unpaidFinesCents ?? row.unpaid_fines_cents ?? 0,
    activeReservations: stats.activeReservations ?? row.active_reservations ?? 0,
  };
}

function generateCardNumber(db, year) {
  const prefix = `R${year}`;
  const rows = db
    .prepare('SELECT card_number FROM users WHERE card_number LIKE ?')
    .all(`${prefix}%`);
  let max = 0;
  for (const row of rows) {
    const value = Number.parseInt(String(row.card_number).slice(prefix.length), 10);
    if (Number.isFinite(value) && value > max) max = value;
  }
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

function selectUserSql() {
  return `
    SELECT u.*,
      (SELECT COUNT(*) FROM loans l WHERE l.user_id = u.id AND l.returned_at IS NULL) AS active_loans,
      (SELECT COUNT(*) FROM loans l WHERE l.user_id = u.id AND l.returned_at IS NULL AND l.due_date < ?) AS overdue_loans,
      (SELECT COALESCE(SUM(l.fine_cents), 0) FROM loans l WHERE l.user_id = u.id AND l.fine_status = 'unpaid') AS unpaid_fines_cents,
      (SELECT COUNT(*) FROM reservations r WHERE r.user_id = u.id AND r.status IN ('waiting', 'ready')) AS active_reservations
    FROM users u
  `;
}

export function getUserById(db, id, today) {
  const row = db.prepare(`${selectUserSql()} WHERE u.id = ?`).get(today, id);
  return row ? mapUser(row) : null;
}

export function listUsers(db, { role = '', status = '', q = '', page = 1, pageSize = 8, today }) {
  const where = ['1 = 1'];
  const filterParams = [];
  if (role) {
    normalizeRole(role);
    where.push('u.role = ?');
    filterParams.push(role);
  }
  if (status) {
    if (!['active', 'disabled'].includes(status)) throw badRequest('用户状态筛选不正确');
    where.push('u.status = ?');
    filterParams.push(status);
  }
  if (q) {
    const like = `%${String(q).replace(/[\\%_]/g, '\\$&')}%`;
    where.push(
      "(u.name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR COALESCE(u.card_number, '') LIKE ? ESCAPE '\\' OR u.phone LIKE ? ESCAPE '\\')",
    );
    filterParams.push(like, like, like, like, like);
  }
  const whereSql = where.join(' AND ');
  const total = db
    .prepare(`SELECT COUNT(*) AS count FROM users u WHERE ${whereSql}`)
    .get(...filterParams).count;
  const safePageSize = Math.min(Math.max(Number(pageSize) || 8, 1), 50);
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(Number(page) || 1, 1), totalPages);
  const rows = db
    .prepare(
      `${selectUserSql()}
       WHERE ${whereSql}
       ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'librarian' THEN 1 ELSE 2 END, u.created_at ASC, u.id ASC
       LIMIT ? OFFSET ?`,
    )
    .all(today, ...filterParams, safePageSize, (safePage - 1) * safePageSize);
  return {
    items: rows.map((row) => mapUser(row)),
    pagination: { page: safePage, pageSize: safePageSize, total, totalPages },
  };
}

function assertUniqueIdentity(db, { username, email, excludeId = null }) {
  const usernameTaken = db
    .prepare('SELECT id FROM users WHERE username = ? AND id <> ?')
    .get(username, excludeId ?? -1);
  if (usernameTaken) throw conflict('该用户名已被使用，请更换一个');
  const emailTaken = db
    .prepare('SELECT id FROM users WHERE email = ? AND id <> ?')
    .get(email, excludeId ?? -1);
  if (emailTaken) throw conflict('该邮箱已被其他账号使用');
}

function createUserRecord(db, { actor, input, role, clock, ip, selfRegister = false, notifyStaffOnReader = false }) {
  const username = normalizeUsername(input.username);
  const name = normalizeName(input.name);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone ?? '');
  const password = input.password;
  const normalizedRole = normalizeRole(role);
  const passwordError = validatePassword(password);
  if (passwordError) throw unprocessable(passwordError);
  assertUniqueIdentity(db, { username, email });

  const nowIso = clock.nowIso();
  const today = clock.today();
  const cardNumber = normalizedRole === 'reader' ? generateCardNumber(db, today.slice(0, 4)) : null;
  const passwordHash = hashPassword(password);

  return withTransaction(db, () => {
    const result = db
      .prepare(
        `INSERT INTO users (username, password_hash, name, email, phone, role, card_number, status, created_at, password_changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      )
      .run(username, passwordHash, name, email, phone, normalizedRole, cardNumber, nowIso, nowIso);
    const userId = Number(result.lastInsertRowid);
    createNotification(db, {
      userId,
      type: 'welcome',
      title: '欢迎来到墨卷图书馆',
      message: selfRegister
        ? '读者账户已创建。你可以在“图书检索”中发现好书，在“我的借阅”中管理借还。'
        : `你的${ROLE_LABELS[normalizedRole]}账户已创建，请妥善保管登录密码。`,
      link: normalizedRole === 'reader' ? '#/reader/home' : '#/dashboard',
      createdAt: nowIso,
    });
    if (notifyStaffOnReader && normalizedRole === 'reader') {
      notifyStaff(db, {
        type: 'reader',
        title: '新读者加入',
        message: `${name} 已完成读者注册，读者证号 ${cardNumber}。`,
        link: '#/dashboard',
        createdAt: nowIso,
      });
    }
    logAudit(db, {
      actor: selfRegister
        ? { id: userId, name, role: 'reader' }
        : actor,
      action: selfRegister ? 'auth.register' : 'user.create',
      entity: 'user',
      entityId: userId,
      detail: selfRegister
        ? `新读者 ${name} 完成注册，读者证号 ${cardNumber}`
        : `创建${ROLE_LABELS[normalizedRole]}账号 ${name}（${username}）`,
      ip,
      createdAt: nowIso,
    });
    return getUserById(db, userId, today);
  });
}

export function createUser(db, actor, input, { clock, ip }) {
  return createUserRecord(db, {
    actor,
    input,
    role: input.role,
    clock,
    ip,
  });
}

export function registerReader(db, input, { clock, ip }) {
  return createUserRecord(db, {
    actor: null,
    input,
    role: 'reader',
    clock,
    ip,
    selfRegister: true,
    notifyStaffOnReader: true,
  });
}

function activeLoanCount(readerId, db) {
  return db
    .prepare('SELECT COUNT(*) AS count FROM loans WHERE user_id = ? AND returned_at IS NULL')
    .get(readerId).count;
}

function activeReservationCount(readerId, db) {
  return db
    .prepare("SELECT COUNT(*) AS count FROM reservations WHERE user_id = ? AND status IN ('waiting', 'ready')")
    .get(readerId).count;
}

function activeAdminCount(db) {
  return db
    .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND status = 'active'")
    .get().count;
}

export function updateUser(db, actor, id, input, { clock }) {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) throw notFound('用户不存在');
  if (!input || typeof input !== 'object') throw badRequest('请求内容格式不正确');

  const name = input.name !== undefined ? normalizeName(input.name) : target.name;
  const email = input.email !== undefined ? normalizeEmail(input.email) : target.email;
  const phone = input.phone !== undefined ? normalizePhone(input.phone) : target.phone;
  const role = input.role !== undefined ? normalizeRole(input.role) : target.role;
  assertUniqueIdentity(db, { username: target.username, email, excludeId: id });

  if (target.id === actor.id && role !== target.role) {
    throw conflict('不能修改自己的账号角色');
  }
  if (target.role === 'admin' && role !== 'admin') {
    if (target.status === 'active' && activeAdminCount(db) <= 1) {
      throw conflict('系统至少需要保留一名启用中的管理员');
    }
  }
  if (target.role === 'reader' && role !== 'reader') {
    if (activeLoanCount(id, db) > 0) throw conflict('该读者尚有未归还图书，暂不能变更角色');
    if (activeReservationCount(id, db) > 0) throw conflict('该读者尚有进行中的预约，暂不能变更角色');
  }

  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    let cardNumber = target.card_number;
    if (role === 'reader' && !cardNumber) {
      cardNumber = generateCardNumber(db, clock.today().slice(0, 4));
    }
    if (role !== 'reader') cardNumber = null;
    db.prepare(
      `UPDATE users SET name = ?, email = ?, phone = ?, role = ?, card_number = ? WHERE id = ?`,
    ).run(name, email, phone, role, cardNumber, id);
    const changes = [];
    if (name !== target.name) changes.push(`姓名：${target.name} → ${name}`);
    if (email !== target.email) changes.push('更新邮箱');
    if (phone !== target.phone) changes.push('更新联系电话');
    if (role !== target.role) changes.push(`角色：${ROLE_LABELS[target.role]} → ${ROLE_LABELS[role]}`);
    logAudit(db, {
      actor,
      action: 'user.update',
      entity: 'user',
      entityId: id,
      detail: `更新用户 ${name}（${target.username}）${changes.length ? `：${changes.join('；')}` : ''}`,
      createdAt: nowIso,
    });
    return getUserById(db, id, clock.today());
  });
}

export function setUserStatus(db, actor, id, status, { clock, ip }) {
  if (!['active', 'disabled'].includes(status)) throw unprocessable('账号状态不正确');
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) throw notFound('用户不存在');
  if (target.id === actor.id) throw conflict('不能停用或启用当前登录的账号');
  if (target.role === 'admin' && target.status === 'active' && status === 'disabled') {
    if (activeAdminCount(db) <= 1) throw conflict('系统至少需要保留一名启用中的管理员');
  }
  if (target.status === status) {
    return getUserById(db, id, clock.today());
  }
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, id);
    if (status === 'disabled') {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    logAudit(db, {
      actor,
      action: 'user.status',
      entity: 'user',
      entityId: id,
      detail: `${status === 'disabled' ? '停用' : '启用'}账号 ${target.name}（${target.username}）`,
      ip,
      createdAt: nowIso,
    });
    return getUserById(db, id, clock.today());
  });
}

export function resetUserPassword(db, actor, id, newPassword, { clock, ip }) {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) throw notFound('用户不存在');
  if (target.id === actor.id) throw conflict('请通过个人资料修改自己的密码');
  const passwordError = validatePassword(newPassword, '新密码');
  if (passwordError) throw unprocessable(passwordError);
  const passwordHash = hashPassword(newPassword);
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    db.prepare('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?').run(
      passwordHash,
      nowIso,
      id,
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    logAudit(db, {
      actor,
      action: 'user.reset_password',
      entity: 'user',
      entityId: id,
      detail: `重置用户 ${target.name}（${target.username}）的登录密码`,
      ip,
      createdAt: nowIso,
    });
    return { id };
  });
}

export function updateProfile(db, actor, input, { clock, ip }) {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(actor.id);
  if (!target) throw notFound('账号不存在');
  const name = input.name !== undefined ? normalizeName(input.name) : target.name;
  const email = input.email !== undefined ? normalizeEmail(input.email) : target.email;
  const phone = input.phone !== undefined ? normalizePhone(input.phone) : target.phone;
  assertUniqueIdentity(db, { username: target.username, email, excludeId: actor.id });
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    db.prepare('UPDATE users SET name = ?, email = ?, phone = ? WHERE id = ?').run(
      name,
      email,
      phone,
      actor.id,
    );
    logAudit(db, {
      actor,
      action: 'profile.update',
      entity: 'user',
      entityId: actor.id,
      detail: `更新个人资料（${name}）`,
      ip,
      createdAt: nowIso,
    });
    return getUserById(db, actor.id, clock.today());
  });
}

export function changePassword(db, actor, currentPassword, newPassword, currentTokenHash, { clock, ip }) {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(actor.id);
  if (!target) throw notFound('账号不存在');
  if (typeof currentPassword !== 'string' || !verifyPassword(currentPassword, target.password_hash)) {
    throw unprocessable('当前密码不正确');
  }
  const passwordError = validatePassword(newPassword, '新密码');
  if (passwordError) throw unprocessable(passwordError);
  if (currentPassword === newPassword) throw unprocessable('新密码不能与当前密码相同');
  const passwordHash = hashPassword(newPassword);
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    db.prepare('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?').run(
      passwordHash,
      nowIso,
      actor.id,
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(
      actor.id,
      currentTokenHash,
    );
    logAudit(db, {
      actor,
      action: 'auth.password_change',
      entity: 'auth',
      entityId: actor.id,
      detail: `账号 ${target.username} 修改了登录密码`,
      ip,
      createdAt: nowIso,
    });
    return { success: true };
  });
}

export function deleteExpiredSessions(db, nowIso) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);
}

export function sessionDays() {
  return SESSION_DAYS;
}
