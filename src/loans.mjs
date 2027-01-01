import { withTransaction } from './database.mjs';
import { badRequest, conflict, forbidden, notFound, unprocessable } from './errors.mjs';
import { addDays, DAY_MS, dateStringInTimeZone, dateTimeStringInTimeZone, diffDays } from './time.mjs';
import { getSettings } from './settings.mjs';
import { logAudit, SYSTEM_ACTOR } from './audit.mjs';
import { createNotification, notifyStaff } from './notifications.mjs';

const LOAN_SELECT = `
  SELECT l.*,
    b.title AS book_title,
    b.author AS book_author,
    b.isbn AS book_isbn,
    b.cover_style AS book_cover_style,
    b.category AS book_category,
    b.call_number AS book_call_number,
    u.name AS reader_name,
    u.username AS reader_username,
    u.card_number AS reader_card,
    u.email AS reader_email
  FROM loans l
  JOIN books b ON b.id = l.book_id
  JOIN users u ON u.id = l.user_id
`;

const RESERVATION_SELECT = `
  SELECT r.*,
    b.title AS book_title,
    b.author AS book_author,
    b.isbn AS book_isbn,
    b.cover_style AS book_cover_style,
    b.category AS book_category,
    b.total_copies AS book_total_copies,
    (b.total_copies - (SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id AND l.returned_at IS NULL)) AS book_available_copies,
    u.name AS reader_name,
    u.username AS reader_username,
    u.card_number AS reader_card,
    u.email AS reader_email
  FROM reservations r
  JOIN books b ON b.id = r.book_id
  JOIN users u ON u.id = r.user_id
`;

function yuan(cents) {
  return `¥${(Number(cents) / 100).toFixed(2)}`;
}

function likePattern(value) {
  return `%${String(value).replace(/[\\%_]/g, '\\$&')}%`;
}

function mapLoanBase(row, today, settings) {
  const returned = Boolean(row.returned_at);
  let overdueDays = 0;
  let status;
  if (returned) {
    overdueDays = Number(row.overdue_days) || 0;
    status = 'returned';
  } else if (row.due_date < today) {
    overdueDays = diffDays(row.due_date, today);
    status = 'overdue';
  } else if (row.due_date <= addDays(today, 3)) {
    status = 'due_soon';
  } else {
    status = 'active';
  }
  const accruedFine = returned ? Number(row.fine_cents) || 0 : overdueDays * settings.finePerDayCents;
  const fineCents = accruedFine;
  const fineStatus = returned ? row.fine_status : overdueDays > 0 ? 'accrued' : 'none';
  return {
    id: row.id,
    bookId: row.book_id,
    userId: row.user_id,
    borrowedAt: row.borrowed_at,
    dueDate: row.due_date,
    returnedAt: row.returned_at || null,
    renewedCount: row.renewed_count,
    overdueDays,
    fineCents,
    fineStatus,
    fineSettledAt: row.fine_settled_at || null,
    fineSettledBy: row.fine_settled_by || null,
    operatorId: row.operator_id || null,
    status,
    canRenew: false,
    renewBlockedReason: null,
    book: {
      id: row.book_id,
      title: row.book_title,
      author: row.book_author,
      isbn: row.book_isbn,
      coverStyle: row.book_cover_style,
      category: row.book_category,
      callNumber: row.book_call_number,
    },
    reader: {
      id: row.user_id,
      name: row.reader_name,
      username: row.reader_username,
      cardNumber: row.reader_card,
      email: row.reader_email,
    },
  };
}

function getRenewMeta(db, loan, settings, today) {
  if (loan.status === 'returned') return { canRenew: false, reason: '该图书已归还' };
  if (loan.status === 'overdue') return { canRenew: false, reason: '图书已逾期，请尽快归还' };
  if (loan.renewedCount >= settings.maxRenews) {
    return { canRenew: false, reason: '已达到最大续借次数' };
  }
  const overdueCount = db
    .prepare('SELECT COUNT(*) AS count FROM loans WHERE user_id = ? AND returned_at IS NULL AND due_date < ? AND id <> ?')
    .get(loan.userId, today, loan.id).count;
  if (overdueCount > 0) return { canRenew: false, reason: '名下有逾期未还图书，暂不能续借' };
  const unpaid = db
    .prepare("SELECT COALESCE(SUM(fine_cents), 0) AS total FROM loans WHERE user_id = ? AND fine_status = 'unpaid'")
    .get(loan.userId).total;
  if (unpaid > 0) return { canRenew: false, reason: `有未缴罚金 ${yuan(unpaid)}，暂不能续借` };
  const waiting = db
    .prepare("SELECT COUNT(*) AS count FROM reservations WHERE book_id = ? AND status = 'waiting'")
    .get(loan.bookId).count;
  if (waiting > 0) return { canRenew: false, reason: '该书已有读者预约排队，暂不能续借' };
  return { canRenew: true, reason: null };
}

function attachRenewMeta(db, loan, settings, today) {
  const meta = getRenewMeta(db, loan, settings, today);
  loan.canRenew = meta.canRenew;
  loan.renewBlockedReason = meta.reason;
  return loan;
}

function getLoanMapped(db, id, settings, clock) {
  const row = db.prepare(`${LOAN_SELECT} WHERE l.id = ?`).get(id);
  if (!row) return null;
  const today = clock.today();
  return attachRenewMeta(db, mapLoanBase(row, today, settings), settings, today);
}

export function listLoans(db, actor, params, { clock }) {
  const settings = getSettings(db);
  const today = clock.today();
  const dueSoon = addDays(today, 3);
  const where = [];
  const baseParams = [];

  if (actor.role === 'reader') {
    where.push('l.user_id = ?');
    baseParams.push(actor.id);
  } else if (params.userId) {
    where.push('l.user_id = ?');
    baseParams.push(Number(params.userId));
  }
  const q = String(params.q || '').trim();
  if (q) {
    const like = likePattern(q);
    where.push(
      "(b.title LIKE ? ESCAPE '\\' OR b.author LIKE ? ESCAPE '\\' OR b.isbn LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\' OR COALESCE(u.card_number, '') LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\')",
    );
    baseParams.push(like, like, like, like, like, like);
  }
  const baseWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const summary = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN l.returned_at IS NULL THEN 1 ELSE 0 END), 0) AS borrowed,
         COALESCE(SUM(CASE WHEN l.returned_at IS NULL AND l.due_date < ? THEN 1 ELSE 0 END), 0) AS overdue,
         COALESCE(SUM(CASE WHEN l.returned_at IS NULL AND l.due_date >= ? AND l.due_date <= ? THEN 1 ELSE 0 END), 0) AS due_soon,
         COALESCE(SUM(CASE WHEN l.returned_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS returned
       FROM loans l
       JOIN books b ON b.id = l.book_id
       JOIN users u ON u.id = l.user_id
       ${baseWhere}`,
    )
    .get(today, today, dueSoon, ...baseParams);

  const status = params.status || 'all';
  const statusWhere = [...where];
  const statusParams = [...baseParams];
  if (status === 'borrowed') {
    statusWhere.push('l.returned_at IS NULL');
  } else if (status === 'overdue') {
    statusWhere.push('l.returned_at IS NULL', 'l.due_date < ?');
    statusParams.push(today);
  } else if (status === 'due_soon') {
    statusWhere.push('l.returned_at IS NULL', 'l.due_date >= ?', 'l.due_date <= ?');
    statusParams.push(today, dueSoon);
  } else if (status === 'returned') {
    statusWhere.push('l.returned_at IS NOT NULL');
  } else if (status !== 'all') {
    throw badRequest('借阅状态筛选不正确');
  }
  const whereSql = statusWhere.length ? `WHERE ${statusWhere.join(' AND ')}` : '';
  const total = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM loans l JOIN books b ON b.id = l.book_id JOIN users u ON u.id = l.user_id ${whereSql}`,
    )
    .get(...statusParams).count;
  const safePageSize = Math.min(Math.max(Number(params.pageSize) || 8, 1), 100);
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(Number(params.page) || 1, 1), totalPages);
  let orderBy;
  if (status === 'returned') {
    orderBy = 'l.returned_at DESC, l.id DESC';
  } else if (status === 'all') {
    orderBy =
      '(l.returned_at IS NOT NULL) ASC, CASE WHEN l.returned_at IS NULL THEN l.due_date END ASC, l.returned_at DESC, l.id DESC';
  } else {
    orderBy = 'l.due_date ASC, l.id ASC';
  }
  const rows = db
    .prepare(
      `${LOAN_SELECT} ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    )
    .all(...statusParams, safePageSize, (safePage - 1) * safePageSize);
  const items = rows.map((row) =>
    attachRenewMeta(db, mapLoanBase(row, today, settings), settings, today),
  );

  let unpaidFinesCents;
  if (actor.role === 'reader' || params.userId) {
    const targetId = actor.role === 'reader' ? actor.id : Number(params.userId);
    unpaidFinesCents = db
      .prepare("SELECT COALESCE(SUM(fine_cents), 0) AS total FROM loans WHERE user_id = ? AND fine_status = 'unpaid'")
      .get(targetId).total;
  } else {
    unpaidFinesCents = db
      .prepare("SELECT COALESCE(SUM(fine_cents), 0) AS total FROM loans WHERE fine_status = 'unpaid'")
      .get().total;
  }

  return {
    items,
    pagination: { page: safePage, pageSize: safePageSize, total, totalPages },
    counts: {
      borrowed: summary.borrowed,
      overdue: summary.overdue,
      due_soon: summary.due_soon,
      returned: summary.returned,
      all: summary.borrowed + summary.returned,
    },
    unpaidFinesCents,
    today,
  };
}

export function borrowBook(db, actor, input, { clock, ip }) {
  const settings = getSettings(db);
  const today = clock.today();
  const nowIso = clock.nowIso();
  const bookId = Number(input?.bookId);
  if (!Number.isInteger(bookId) || bookId <= 0) throw unprocessable('请选择要借阅的图书');
  let targetId;
  if (actor.role === 'reader') targetId = actor.id;
  else targetId = Number(input?.userId);
  if (!Number.isInteger(targetId) || targetId <= 0) throw unprocessable('请选择借阅读者');
  const self = actor.role === 'reader';
  const prefix = self ? '您' : '该读者';

  return withTransaction(db, () => {
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!target) throw notFound('读者不存在');
    if (target.role !== 'reader') throw conflict('只有读者账号可以借阅图书');
    if (target.status !== 'active') throw conflict(`${prefix}的账号已停用，无法办理借阅`);
    const book = db.prepare('SELECT * FROM books WHERE id = ? AND is_deleted = 0').get(bookId);
    if (!book) throw notFound('图书不存在或已下架');

    const duplicate = db
      .prepare('SELECT id FROM loans WHERE user_id = ? AND book_id = ? AND returned_at IS NULL')
      .get(targetId, bookId);
    if (duplicate) throw conflict(`${prefix}已借阅《${book.title}》，请先归还后再借`);

    const unpaid = db
      .prepare("SELECT COALESCE(SUM(fine_cents), 0) AS total FROM loans WHERE user_id = ? AND fine_status = 'unpaid'")
      .get(targetId).total;
    if (unpaid > 0) {
      throw conflict(`${prefix}有未缴罚金 ${yuan(unpaid)}，请先结清后再借阅`);
    }
    const activeCount = db
      .prepare('SELECT COUNT(*) AS count FROM loans WHERE user_id = ? AND returned_at IS NULL')
      .get(targetId).count;
    if (activeCount >= settings.maxBorrow) {
      throw conflict(`${prefix}已达到最多可借 ${settings.maxBorrow} 册的上限，请先归还部分图书`);
    }
    const overdueCount = db
      .prepare('SELECT COUNT(*) AS count FROM loans WHERE user_id = ? AND returned_at IS NULL AND due_date < ?')
      .get(targetId, today).count;
    if (overdueCount > 0) {
      throw conflict(`${prefix}有 ${overdueCount} 本逾期未还图书，请先归还后再借阅`);
    }

    const activeCopies = db
      .prepare('SELECT COUNT(*) AS count FROM loans WHERE book_id = ? AND returned_at IS NULL')
      .get(bookId).count;
    const availableCopies = book.total_copies - activeCopies;
    const readyCount = db
      .prepare("SELECT COUNT(*) AS count FROM reservations WHERE book_id = ? AND status = 'ready'")
      .get(bookId).count;
    const hold = db
      .prepare(
        "SELECT * FROM reservations WHERE book_id = ? AND user_id = ? AND status = 'ready' ORDER BY created_at ASC, id ASC LIMIT 1",
      )
      .get(bookId, targetId);
    if (hold) {
      if (availableCopies < 1) throw conflict('预约保留的复本状态异常，请联系管理员');
    } else if (availableCopies - readyCount < 1) {
      const waiting = db
        .prepare("SELECT id FROM reservations WHERE book_id = ? AND user_id = ? AND status = 'waiting'")
        .get(bookId, targetId);
      if (waiting) throw conflict(`${prefix}已预约这本书，目前仍在排队中，请耐心等待`);
      if (availableCopies > 0) {
        throw conflict('当前可借复本已被其他读者预约保留，可预约后排队');
      }
      throw conflict('当前暂无可借复本，可预约后排队');
    }

    const dueDate = addDays(today, settings.loanDays);
    const result = db
      .prepare(
        `INSERT INTO loans (book_id, user_id, borrowed_at, due_date, operator_id)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(bookId, targetId, nowIso, dueDate, actor.id);
    const loanId = Number(result.lastInsertRowid);
    if (hold) {
      db.prepare("UPDATE reservations SET status = 'fulfilled', closed_at = ? WHERE id = ?").run(
        nowIso,
        hold.id,
      );
    }
    logAudit(db, {
      actor,
      action: 'loan.create',
      entity: 'loan',
      entityId: loanId,
      detail: `借出《${book.title}》给 ${target.name}（${target.card_number}），应还日期 ${dueDate}${hold ? '，使用预约保留复本' : ''}`,
      ip,
      createdAt: nowIso,
    });
    return getLoanMapped(db, loanId, settings, clock);
  });
}

export function returnLoan(db, actor, loanId, { clock, ip }) {
  const settings = getSettings(db);
  const today = clock.today();
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    const row = db.prepare(`${LOAN_SELECT} WHERE l.id = ?`).get(loanId);
    if (!row) throw notFound('借阅记录不存在');
    if (actor.role === 'reader' && row.user_id !== actor.id) {
      throw forbidden('只能归还自己借阅的图书');
    }
    if (row.returned_at) throw conflict('该借阅记录已归还，请勿重复操作');
    const overdueDays = row.due_date < today ? diffDays(row.due_date, today) : 0;
    const fine = overdueDays * settings.finePerDayCents;
    db.prepare(
      `UPDATE loans SET returned_at = ?, overdue_days = ?, fine_cents = ?, fine_status = ?
       WHERE id = ?`,
    ).run(nowIso, overdueDays, fine, fine > 0 ? 'unpaid' : 'none', loanId);
    if (fine > 0) {
      createNotification(db, {
        userId: row.user_id,
        type: 'fine',
        title: '图书逾期归还提醒',
        message: `《${row.book_title}》已归还，逾期 ${overdueDays} 天，产生逾期费 ${yuan(fine)}，请到服务台结清。`,
        link: '#/reader/loans',
        createdAt: nowIso,
      });
    }
    const promoted = promoteReservations(db, row.book_id, clock, settings);
    logAudit(db, {
      actor,
      action: 'loan.return',
      entity: 'loan',
      entityId: loanId,
      detail: `归还《${row.book_title}》（读者 ${row.reader_name}）${fine > 0 ? `，逾期 ${overdueDays} 天，产生罚金 ${yuan(fine)}` : ''}${promoted ? `，自动通知 ${promoted} 位预约读者` : ''}`,
      ip,
      createdAt: nowIso,
    });
    return getLoanMapped(db, loanId, settings, clock);
  });
}

export function renewLoan(db, actor, loanId, { clock, ip }) {
  const settings = getSettings(db);
  const today = clock.today();
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    const row = db.prepare(`${LOAN_SELECT} WHERE l.id = ?`).get(loanId);
    if (!row) throw notFound('借阅记录不存在');
    if (actor.role === 'reader' && row.user_id !== actor.id) {
      throw forbidden('只能续借自己借阅的图书');
    }
    if (row.returned_at) throw conflict('已归还的图书不能续借');
    const loan = attachRenewMeta(
      db,
      mapLoanBase(row, today, settings),
      settings,
      today,
    );
    if (!loan.canRenew) {
      throw conflict(loan.renewBlockedReason || '当前借阅不符合续借条件');
    }
    const newDueDate = addDays(row.due_date, settings.renewDays);
    db.prepare('UPDATE loans SET due_date = ?, renewed_count = renewed_count + 1 WHERE id = ?').run(
      newDueDate,
      loanId,
    );
    logAudit(db, {
      actor,
      action: 'loan.renew',
      entity: 'loan',
      entityId: loanId,
      detail: `为《${row.book_title}》（读者 ${row.reader_name}）办理续借，应还日期延长至 ${newDueDate}`,
      ip,
      createdAt: nowIso,
    });
    return getLoanMapped(db, loanId, settings, clock);
  });
}

export function settleFine(db, actor, loanId, action, { clock, ip }) {
  if (!['pay', 'waive'].includes(action)) throw unprocessable('罚金处理方式不正确');
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    const row = db.prepare(`${LOAN_SELECT} WHERE l.id = ?`).get(loanId);
    if (!row) throw notFound('借阅记录不存在');
    if (!row.returned_at) throw conflict('图书尚未归还，暂不能结算罚金');
    if (row.fine_status !== 'unpaid' || row.fine_cents <= 0) {
      throw conflict('该借阅记录没有待缴罚金');
    }
    const nextStatus = action === 'pay' ? 'paid' : 'waived';
    db.prepare(
      'UPDATE loans SET fine_status = ?, fine_settled_at = ?, fine_settled_by = ? WHERE id = ?',
    ).run(nextStatus, nowIso, actor.id, loanId);
    createNotification(db, {
      userId: row.user_id,
      type: 'fine',
      title: action === 'pay' ? '逾期费已结清' : '逾期费已免除',
      message:
        action === 'pay'
          ? `《${row.book_title}》的逾期费 ${yuan(row.fine_cents)} 已确认缴纳，感谢配合。`
          : `《${row.book_title}》的逾期费 ${yuan(row.fine_cents)} 已由馆员免除。`,
      link: '#/reader/loans',
      createdAt: nowIso,
    });
    logAudit(db, {
      actor,
      action: action === 'pay' ? 'fine.pay' : 'fine.waive',
      entity: 'loan',
      entityId: loanId,
      detail: `${action === 'pay' ? '收取' : '免除'}《${row.book_title}》（读者 ${row.reader_name}）逾期费 ${yuan(row.fine_cents)}`,
      ip,
      createdAt: nowIso,
    });
    return getLoanMapped(db, loanId, getSettings(db), clock);
  });
}

export function promoteReservations(db, bookId, clock, settings = null) {
  const activeSettings = settings || getSettings(db);
  const book = db
    .prepare('SELECT id, title, total_copies, is_deleted FROM books WHERE id = ?')
    .get(bookId);
  if (!book || book.is_deleted) return 0;
  const activeCopies = db
    .prepare('SELECT COUNT(*) AS count FROM loans WHERE book_id = ? AND returned_at IS NULL')
    .get(bookId).count;
  const available = book.total_copies - activeCopies;
  let ready = db
    .prepare("SELECT COUNT(*) AS count FROM reservations WHERE book_id = ? AND status = 'ready'")
    .get(bookId).count;
  let promoted = 0;
  while (ready < available) {
    const next = db
      .prepare(
        `SELECT r.*, u.name AS reader_name
         FROM reservations r JOIN users u ON u.id = r.user_id
         WHERE r.book_id = ? AND r.status = 'waiting'
         ORDER BY r.created_at ASC, r.id ASC LIMIT 1`,
      )
      .get(bookId);
    if (!next) break;
    const now = clock.now();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + activeSettings.reservationHoldDays * DAY_MS).toISOString();
    db.prepare("UPDATE reservations SET status = 'ready', ready_at = ?, expires_at = ? WHERE id = ?").run(
      nowIso,
      expiresAt,
      next.id,
    );
    const deadline = dateTimeStringInTimeZone(new Date(expiresAt), clock.timeZone);
    createNotification(db, {
      userId: next.user_id,
      type: 'reservation',
      title: '预约图书已到馆',
      message: `您预约的《${book.title}》已到馆，请在 ${deadline} 前借阅，逾期将自动释放。`,
      link: '#/reader/reservations',
      createdAt: nowIso,
    });
    logAudit(db, {
      actor: SYSTEM_ACTOR,
      action: 'reservation.ready',
      entity: 'reservation',
      entityId: next.id,
      detail: `《${book.title}》已为读者 ${next.reader_name} 保留，保留截止 ${deadline}`,
      createdAt: nowIso,
    });
    ready += 1;
    promoted += 1;
  }
  return promoted;
}

export function sweepReservations(db, clock) {
  const nowIso = clock.nowIso();
  const expired = db
    .prepare(
      `SELECT r.id, r.book_id, r.user_id, b.title AS book_title, u.name AS reader_name
       FROM reservations r JOIN books b ON b.id = r.book_id JOIN users u ON u.id = r.user_id
       WHERE r.status = 'ready' AND r.expires_at IS NOT NULL AND r.expires_at <= ?`,
    )
    .all(nowIso);
  if (expired.length === 0) return 0;
  return withTransaction(db, () => {
    const settings = getSettings(db);
    const update = db.prepare(
      "UPDATE reservations SET status = 'expired', closed_at = ? WHERE id = ? AND status = 'ready'",
    );
    const books = new Set();
    let count = 0;
    for (const row of expired) {
      const result = update.run(nowIso, row.id);
      if (result.changes > 0) {
        count += 1;
        books.add(row.book_id);
        logAudit(db, {
          actor: SYSTEM_ACTOR,
          action: 'reservation.expire',
          entity: 'reservation',
          entityId: row.id,
          detail: `读者 ${row.reader_name} 的《${row.book_title}》预约保留已到期，自动释放`,
          createdAt: nowIso,
        });
      }
    }
    for (const bookId of books) promoteReservations(db, bookId, clock, settings);
    return count;
  });
}

function queuePositionFor(db, row) {
  if (row.status === 'waiting') {
    const ready = db
      .prepare("SELECT COUNT(*) AS count FROM reservations WHERE book_id = ? AND status = 'ready'")
      .get(row.book_id).count;
    const ahead = db
      .prepare(
        `SELECT COUNT(*) AS count FROM reservations
         WHERE book_id = ? AND status = 'waiting'
           AND (created_at < ? OR (created_at = ? AND id < ?))`,
      )
      .get(row.book_id, row.created_at, row.created_at, row.id).count;
    return ready + ahead + 1;
  }
  return null;
}

function mapReservation(row, queuePosition = null) {
  return {
    id: row.id,
    bookId: row.book_id,
    userId: row.user_id,
    status: row.status,
    createdAt: row.created_at,
    readyAt: row.ready_at || null,
    expiresAt: row.expires_at || null,
    closedAt: row.closed_at || null,
    queuePosition,
    book: {
      id: row.book_id,
      title: row.book_title,
      author: row.book_author,
      isbn: row.book_isbn,
      coverStyle: row.book_cover_style,
      category: row.book_category,
      totalCopies: row.book_total_copies,
      availableCopies: Math.max(0, row.book_available_copies),
    },
    reader: {
      id: row.user_id,
      name: row.reader_name,
      username: row.reader_username,
      cardNumber: row.reader_card,
      email: row.reader_email,
    },
  };
}

export function createReservation(db, userId, bookIdInput, { clock, ip }) {
  const settings = getSettings(db);
  const bookId = Number(bookIdInput);
  if (!Number.isInteger(bookId) || bookId <= 0) throw unprocessable('请选择要预约的图书');
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    const reader = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!reader) throw notFound('读者账号不存在');
    if (reader.role !== 'reader') throw forbidden('只有读者账号可以预约图书');
    if (reader.status !== 'active') throw conflict('账号已停用，无法预约图书');
    const book = db.prepare('SELECT * FROM books WHERE id = ? AND is_deleted = 0').get(bookId);
    if (!book) throw notFound('图书不存在或已下架');
    const existing = db
      .prepare("SELECT id FROM reservations WHERE book_id = ? AND user_id = ? AND status IN ('waiting', 'ready')")
      .get(bookId, userId);
    if (existing) throw conflict('您已预约这本书，请勿重复预约');
    const activeLoan = db
      .prepare('SELECT id FROM loans WHERE book_id = ? AND user_id = ? AND returned_at IS NULL')
      .get(bookId, userId);
    if (activeLoan) throw conflict('您正在借阅这本书，请归还后再预约');
    const activeCopies = db
      .prepare('SELECT COUNT(*) AS count FROM loans WHERE book_id = ? AND returned_at IS NULL')
      .get(bookId).count;
    const available = book.total_copies - activeCopies;
    const readyCount = db
      .prepare("SELECT COUNT(*) AS count FROM reservations WHERE book_id = ? AND status = 'ready'")
      .get(bookId).count;
    if (available - readyCount > 0) throw conflict('当前有可借复本，请直接借阅');

    const result = db
      .prepare("INSERT INTO reservations (book_id, user_id, status, created_at) VALUES (?, ?, 'waiting', ?)")
      .run(bookId, userId, nowIso);
    const reservationId = Number(result.lastInsertRowid);
    const position = queuePositionFor(
      db,
      db.prepare('SELECT * FROM reservations WHERE id = ?').get(reservationId),
    );
    logAudit(db, {
      actor: { id: reader.id, name: reader.name, role: 'reader' },
      action: 'reservation.create',
      entity: 'reservation',
      entityId: reservationId,
      detail: `预约《${book.title}》，当前排队第 ${position} 位`,
      ip,
      createdAt: nowIso,
    });
    notifyStaff(db, {
      type: 'reservation',
      title: '读者预约图书',
      message: `${reader.name} 预约了《${book.title}》，当前排队第 ${position} 位。`,
      link: '#/reservations',
      createdAt: nowIso,
    });
    const mapped = getReservationById(db, reservationId);
    return { ...mapped, queuePosition: position };
  });
}

export function getReservationById(db, id) {
  const row = db.prepare(`${RESERVATION_SELECT} WHERE r.id = ?`).get(id);
  if (!row) return null;
  return mapReservation(row, queuePositionFor(db, row));
}

export function listReservations(db, actor, params, { clock }) {
  const scope = params.scope || 'all';
  if (!['active', 'history', 'all'].includes(scope)) throw badRequest('预约范围筛选不正确');
  const where = [];
  const baseParams = [];
  if (actor.role === 'reader') {
    where.push('r.user_id = ?');
    baseParams.push(actor.id);
  }
  const q = String(params.q || '').trim();
  if (q) {
    const like = likePattern(q);
    where.push(
      "(b.title LIKE ? ESCAPE '\\' OR b.author LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\' OR COALESCE(u.card_number, '') LIKE ? ESCAPE '\\')",
    );
    baseParams.push(like, like, like, like);
  }
  const baseWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const summary = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN r.status = 'waiting' THEN 1 ELSE 0 END), 0) AS waiting,
         COALESCE(SUM(CASE WHEN r.status = 'ready' THEN 1 ELSE 0 END), 0) AS ready,
         COALESCE(SUM(CASE WHEN r.status IN ('fulfilled', 'cancelled', 'expired') THEN 1 ELSE 0 END), 0) AS history
       FROM reservations r JOIN books b ON b.id = r.book_id JOIN users u ON u.id = r.user_id
       ${baseWhere}`,
    )
    .get(...baseParams);
  const scopeWhere = [...where];
  const scopeParams = [...baseParams];
  if (scope === 'active') scopeWhere.push("r.status IN ('waiting', 'ready')");
  if (scope === 'history') scopeWhere.push("r.status IN ('fulfilled', 'cancelled', 'expired')");
  const whereSql = scopeWhere.length ? `WHERE ${scopeWhere.join(' AND ')}` : '';
  const total = db
    .prepare(
      `SELECT COUNT(*) AS count FROM reservations r JOIN books b ON b.id = r.book_id JOIN users u ON u.id = r.user_id ${whereSql}`,
    )
    .get(...scopeParams).count;
  const safePageSize = Math.min(Math.max(Number(params.pageSize) || 8, 1), 50);
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(Number(params.page) || 1, 1), totalPages);
  const rows = db
    .prepare(
      `${RESERVATION_SELECT} ${whereSql}
       ORDER BY CASE r.status WHEN 'ready' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END,
         CASE WHEN r.status = 'ready' THEN r.expires_at END ASC,
         CASE WHEN r.status = 'waiting' THEN r.created_at END ASC,
         COALESCE(r.closed_at, r.created_at) DESC, r.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...scopeParams, safePageSize, (safePage - 1) * safePageSize);
  return {
    items: rows.map((row) => mapReservation(row, queuePositionFor(db, row))),
    pagination: { page: safePage, pageSize: safePageSize, total, totalPages },
    counts: {
      waiting: summary.waiting,
      ready: summary.ready,
      active: summary.waiting + summary.ready,
      history: summary.history,
      all: summary.waiting + summary.ready + summary.history,
    },
  };
}

export function cancelReservation(db, actor, id, { clock, ip }) {
  const settings = getSettings(db);
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    const row = db.prepare(`${RESERVATION_SELECT} WHERE r.id = ?`).get(id);
    if (!row) throw notFound('预约记录不存在');
    if (actor.role === 'reader' && row.user_id !== actor.id) {
      throw forbidden('只能取消自己的预约');
    }
    if (!['waiting', 'ready'].includes(row.status)) {
      throw conflict('该预约已结束，无需再次取消');
    }
    db.prepare("UPDATE reservations SET status = 'cancelled', closed_at = ? WHERE id = ?").run(nowIso, id);
    if (row.status === 'ready') promoteReservations(db, row.book_id, clock, settings);
    logAudit(db, {
      actor,
      action: 'reservation.cancel',
      entity: 'reservation',
      entityId: id,
      detail: `取消 ${row.reader_name} 对《${row.book_title}》的预约${row.status === 'ready' ? '（释放已保留复本）' : ''}`,
      ip,
      createdAt: nowIso,
    });
    return getReservationById(db, id);
  });
}

export function exportLoanRows(db, { clock }) {
  const settings = getSettings(db);
  const today = clock.today();
  const rows = db.prepare(`${LOAN_SELECT} ORDER BY l.id ASC`).all();
  return rows.map((row) => {
    const loan = attachRenewMeta(db, mapLoanBase(row, today, settings), settings, today);
    return [
      loan.id,
      loan.book.title,
      loan.book.isbn,
      loan.reader.name,
      loan.reader.cardNumber || '',
      dateStringInTimeZone(new Date(loan.borrowedAt), clock.timeZone),
      loan.dueDate,
      loan.returnedAt ? dateStringInTimeZone(new Date(loan.returnedAt), clock.timeZone) : '',
      { active: '借阅中', due_soon: '即将到期', overdue: '已逾期', returned: '已归还' }[loan.status],
      loan.renewedCount,
      loan.overdueDays,
      (loan.fineCents / 100).toFixed(2),
      { none: '无罚金', accrued: '预计罚金', unpaid: '待缴', paid: '已缴', waived: '已免除' }[loan.fineStatus] || '',
    ];
  });
}
