import { badRequest } from './errors.mjs';
import { addDays, DAY_MS, diffDays, monthKeyOf, monthLabel, recentMonthKeys } from './time.mjs';
import { mapAudit } from './audit.mjs';
import { getSettings } from './settings.mjs';
import { listBooks } from './books.mjs';
import { listLoans } from './loans.mjs';
import { listAnnouncements } from './announcements.mjs';

export function getPublicOverview(db) {
  const books = db
    .prepare(
      `SELECT COUNT(*) AS titles, COALESCE(SUM(total_copies), 0) AS copies,
         COUNT(DISTINCT category) AS categories
       FROM books WHERE is_deleted = 0`,
    )
    .get();
  const readers = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'reader'").get().count;
  const activeLoans = db.prepare('SELECT COUNT(*) AS count FROM loans WHERE returned_at IS NULL').get().count;
  return {
    titles: books.titles,
    copies: books.copies,
    categories: books.categories,
    readers,
    activeLoans,
  };
}

function attentionLoans(db, today, limit = 6) {
  const dueLimit = addDays(today, 3);
  const rows = db
    .prepare(
      `SELECT l.*, b.title AS book_title, b.author AS book_author, b.cover_style AS book_cover_style,
         u.name AS reader_name, u.card_number AS reader_card
       FROM loans l JOIN books b ON b.id = l.book_id JOIN users u ON u.id = l.user_id
       WHERE l.returned_at IS NULL AND l.due_date <= ?
       ORDER BY l.due_date ASC, l.id ASC LIMIT ?`,
    )
    .all(dueLimit, limit);
  return rows.map((row) => {
    const overdueDays = row.due_date < today ? diffDays(row.due_date, today) : 0;
    return {
      id: row.id,
      dueDate: row.due_date,
      status: overdueDays > 0 ? 'overdue' : 'due_soon',
      overdueDays,
      book: {
        id: row.book_id,
        title: row.book_title,
        author: row.book_author,
        coverStyle: row.book_cover_style,
      },
      reader: {
        id: row.user_id,
        name: row.reader_name,
        cardNumber: row.reader_card,
      },
    };
  });
}

export function getStaffOverview(db, { months = 6, clock }) {
  const settings = getSettings(db);
  if (![3, 6, 12].includes(months)) throw badRequest('统计周期仅支持 3、6 或 12 个月');
  const today = clock.today();
  const dueLimit = addDays(today, 3);
  const totals = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM books WHERE is_deleted = 0) AS total_titles,
         (SELECT COALESCE(SUM(total_copies), 0) FROM books WHERE is_deleted = 0) AS total_copies,
         (SELECT COUNT(*) FROM loans WHERE returned_at IS NULL) AS active_loans,
         (SELECT COUNT(*) FROM loans WHERE returned_at IS NULL AND due_date < ?) AS overdue_loans,
         (SELECT COUNT(*) FROM loans WHERE returned_at IS NULL AND due_date >= ? AND due_date <= ?) AS due_soon_loans,
         (SELECT COUNT(*) FROM loans) AS total_loans,
         (SELECT COUNT(*) FROM loans WHERE returned_at IS NOT NULL) AS returned_loans,
         (SELECT COUNT(*) FROM users WHERE role = 'reader') AS total_readers,
         (SELECT COUNT(*) FROM users WHERE role = 'reader' AND status = 'active') AS active_readers,
         (SELECT COALESCE(SUM(fine_cents), 0) FROM loans WHERE fine_status = 'unpaid') AS unpaid_fines_cents,
         (SELECT COUNT(*) FROM loans WHERE fine_status = 'unpaid') AS unpaid_fine_count,
         (SELECT COUNT(*) FROM reservations WHERE status = 'waiting') AS waiting_reservations,
         (SELECT COUNT(*) FROM reservations WHERE status = 'ready') AS ready_reservations`,
    )
    .get(today, today, dueLimit);
  const stats = {
    totalTitles: totals.total_titles,
    totalCopies: totals.total_copies,
    availableCopies: Math.max(0, totals.total_copies - totals.active_loans),
    activeLoans: totals.active_loans,
    overdueLoans: totals.overdue_loans,
    dueSoonLoans: totals.due_soon_loans,
    totalLoans: totals.total_loans,
    returnedLoans: totals.returned_loans,
    totalReaders: totals.total_readers,
    activeReaders: totals.active_readers,
    unpaidFinesCents: totals.unpaid_fines_cents,
    unpaidFineCount: totals.unpaid_fine_count,
    waitingReservations: totals.waiting_reservations,
    readyReservations: totals.ready_reservations,
  };

  const keys = recentMonthKeys(today, months);
  const keySet = new Set(keys);
  const cutoffIso = new Date(clock.now().getTime() - (months * 32 + 2) * DAY_MS).toISOString();
  const loanTimes = db
    .prepare('SELECT borrowed_at, returned_at FROM loans WHERE borrowed_at >= ? OR returned_at >= ?')
    .all(cutoffIso, cutoffIso);
  const buckets = new Map(keys.map((key) => [key, { borrowed: 0, returned: 0 }]));
  for (const row of loanTimes) {
    const borrowKey = monthKeyOf(new Date(row.borrowed_at), clock.timeZone);
    if (keySet.has(borrowKey)) buckets.get(borrowKey).borrowed += 1;
    if (row.returned_at) {
      const returnKey = monthKeyOf(new Date(row.returned_at), clock.timeZone);
      if (keySet.has(returnKey)) buckets.get(returnKey).returned += 1;
    }
  }
  const trend = keys.map((key) => ({
    month: key,
    label: monthLabel(key),
    borrowed: buckets.get(key).borrowed,
    returned: buckets.get(key).returned,
  }));

  const categories = db
    .prepare(
      `SELECT b.category,
         COUNT(*) AS titles,
         COALESCE(SUM(b.total_copies), 0) AS copies,
         (SELECT COUNT(*) FROM loans l JOIN books b2 ON b2.id = l.book_id
           WHERE b2.category = b.category AND b2.is_deleted = 0 AND l.returned_at IS NULL) AS active_loans
       FROM books b WHERE b.is_deleted = 0
       GROUP BY b.category
       ORDER BY copies DESC, titles DESC, b.category ASC`,
    )
    .all()
    .map((row) => ({
      category: row.category,
      titles: row.titles,
      copies: row.copies,
      activeLoans: row.active_loans,
    }));

  const popularBooks = db
    .prepare(
      `SELECT b.id, b.title, b.author, b.cover_style, b.category, b.total_copies,
         COUNT(l.id) AS loan_count,
         (SELECT COUNT(*) FROM loans la WHERE la.book_id = b.id AND la.returned_at IS NULL) AS active_loans
       FROM books b LEFT JOIN loans l ON l.book_id = b.id
       WHERE b.is_deleted = 0
       GROUP BY b.id
       ORDER BY loan_count DESC, b.id ASC
       LIMIT 6`,
    )
    .all()
    .map((row) => ({
      id: row.id,
      title: row.title,
      author: row.author,
      coverStyle: row.cover_style,
      category: row.category,
      loanCount: row.loan_count,
      totalCopies: row.total_copies,
      availableCopies: Math.max(0, row.total_copies - row.active_loans),
    }));

  const topReaders = db
    .prepare(
      `SELECT u.id, u.name, u.card_number, u.status,
         COUNT(l.id) AS loan_count,
         COALESCE(SUM(CASE WHEN l.returned_at IS NULL THEN 1 ELSE 0 END), 0) AS active_loans
       FROM users u JOIN loans l ON l.user_id = u.id
       WHERE u.role = 'reader'
       GROUP BY u.id
       ORDER BY loan_count DESC, u.id ASC
       LIMIT 5`,
    )
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      cardNumber: row.card_number,
      loanCount: row.loan_count,
      activeLoans: row.active_loans,
    }));

  const recentActivity = db
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 8')
    .all()
    .map(mapAudit);

  return {
    stats,
    trend,
    categories,
    popularBooks,
    topReaders,
    attentionLoans: attentionLoans(db, today, 6),
    recentActivity,
    rangeMonths: months,
    generatedAt: clock.nowIso(),
    rules: {
      loanDays: settings.loanDays,
      maxBorrow: settings.maxBorrow,
      renewDays: settings.renewDays,
      maxRenews: settings.maxRenews,
      finePerDayCents: settings.finePerDayCents,
      reservationHoldDays: settings.reservationHoldDays,
    },
  };
}

export function getReaderOverview(db, user, { clock }) {
  const settings = getSettings(db);
  const loanData = listLoans(db, user, { status: 'borrowed', page: 1, pageSize: 5 }, { clock });
  const favoritesCount = db
    .prepare(
      `SELECT COUNT(*) AS count FROM favorites f JOIN books b ON b.id = f.book_id
       WHERE f.user_id = ? AND b.is_deleted = 0`,
    )
    .get(user.id).count;
  const reservationCounts = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'waiting' THEN 1 ELSE 0 END), 0) AS waiting,
         COALESCE(SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END), 0) AS ready
       FROM reservations WHERE user_id = ?`,
    )
    .get(user.id);
  const recommendedBooks = listBooks(db, user, { sort: 'popular', page: 1, pageSize: 6 }).items;
  const categories = db
    .prepare(
      `SELECT category, COUNT(*) AS titles, COALESCE(SUM(total_copies), 0) AS copies
       FROM books WHERE is_deleted = 0
       GROUP BY category ORDER BY titles DESC, copies DESC, category ASC`,
    )
    .all();
  return {
    stats: {
      activeLoans: loanData.counts.borrowed,
      overdueLoans: loanData.counts.overdue,
      dueSoonLoans: loanData.counts.due_soon,
      favoritesCount,
      reservationsWaiting: reservationCounts.waiting,
      reservationsReady: reservationCounts.ready,
      unpaidFinesCents: loanData.unpaidFinesCents,
      maxBorrow: settings.maxBorrow,
    },
    currentLoans: loanData.items,
    recommendedBooks,
    announcements: listAnnouncements(db, { limit: 3 }),
    categories,
    rules: {
      loanDays: settings.loanDays,
      maxBorrow: settings.maxBorrow,
      renewDays: settings.renewDays,
      maxRenews: settings.maxRenews,
      finePerDayCents: settings.finePerDayCents,
      reservationHoldDays: settings.reservationHoldDays,
    },
    generatedAt: clock.nowIso(),
  };
}
