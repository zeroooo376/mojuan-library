import { withTransaction } from './database.mjs';
import { badRequest, conflict, notFound, unprocessable } from './errors.mjs';
import { CATEGORIES, COVER_STYLE_COUNT } from './constants.mjs';
import { isValidIsbn, normalizeIsbn, isbn13FromBody } from './security.mjs';
import { logAudit } from './audit.mjs';
import { parseCsv, toCsv } from './csv.mjs';
import { promoteReservations } from './loans.mjs';

const BOOK_SELECT = `
  SELECT b.*,
    (b.total_copies - (SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id AND l.returned_at IS NULL)) AS available_copies,
    (SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id AND l.returned_at IS NULL) AS active_loans,
    (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id AND r.status = 'ready') AS ready_holds,
    (SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id) AS loan_count
  FROM books b
`;

export const BOOK_CSV_HEADERS = [
  '书名',
  '作者',
  'ISBN',
  '分类',
  '出版社',
  '出版年',
  '索书号',
  '馆藏地',
  '复本数',
  '单价（元）',
  '简介',
  '封面风格',
];

const IMPORT_HEADER_MAP = {
  书名: 'title',
  作者: 'author',
  ISBN: 'isbn',
  分类: 'category',
  出版社: 'publisher',
  出版年: 'publishYear',
  索书号: 'callNumber',
  馆藏地: 'location',
  复本数: 'totalCopies',
  '单价（元）': 'priceYuan',
  '单价(元)': 'priceYuan',
  单价: 'priceYuan',
  简介: 'description',
  封面风格: 'coverStyle',
};

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

export function mapBookRow(row, extra = {}) {
  const totalCopies = row.total_copies;
  const activeLoans = row.active_loans || 0;
  const availableCopies = Math.max(0, totalCopies - activeLoans);
  const readyHolds = row.ready_holds || 0;
  const borrowableCopies = Math.max(0, availableCopies - readyHolds);
  return {
    id: row.id,
    isbn: row.isbn,
    title: row.title,
    author: row.author,
    publisher: row.publisher,
    publishYear: row.publish_year ?? null,
    category: row.category,
    description: row.description,
    callNumber: row.call_number,
    location: row.location,
    totalCopies,
    availableCopies,
    activeLoans,
    readyHolds,
    borrowableCopies,
    loanCount: row.loan_count || 0,
    priceCents: row.price_cents,
    coverStyle: row.cover_style,
    status:
      borrowableCopies > 0 ? 'available' : availableCopies > 0 ? 'reserved' : 'out',
    favorited: Boolean(extra.favorited),
    myReservationStatus: extra.myReservationStatus || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function attachUserStateForRows(db, user, rows) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(', ');
  const favoriteSet = new Set(
    db
      .prepare(`SELECT book_id FROM favorites WHERE user_id = ? AND book_id IN (${placeholders})`)
      .all(user.id, ...ids)
      .map((row) => row.book_id),
  );
  const reservationMap = new Map(
    db
      .prepare(
        `SELECT book_id, status FROM reservations
         WHERE user_id = ? AND status IN ('waiting', 'ready') AND book_id IN (${placeholders})`,
      )
      .all(user.id, ...ids)
      .map((row) => [row.book_id, row.status]),
  );
  return rows.map((row) =>
    mapBookRow(row, {
      favorited: favoriteSet.has(row.id),
      myReservationStatus: reservationMap.get(row.id) || null,
    }),
  );
}

export function listBooks(db, user, params = {}) {
  const where = ['b.is_deleted = 0'];
  const paramsList = [];
  const q = String(params.q || '').trim();
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push(
      "(b.title LIKE ? ESCAPE '\\' OR b.author LIKE ? ESCAPE '\\' OR b.isbn LIKE ? ESCAPE '\\' OR b.publisher LIKE ? ESCAPE '\\' OR b.call_number LIKE ? ESCAPE '\\')",
    );
    paramsList.push(like, like, like, like, like);
  }
  const category = String(params.category || '').trim();
  if (category) {
    where.push('b.category = ?');
    paramsList.push(category);
  }
  if (params.favoritesOnly) {
    where.push(
      'EXISTS (SELECT 1 FROM favorites fv WHERE fv.book_id = b.id AND fv.user_id = ?)',
    );
    paramsList.push(user.id);
  }
  const baseSql = `${BOOK_SELECT} WHERE ${where.join(' AND ')}`;
  const outerWhere = [];
  const availability = params.availability || 'all';
  if (availability === 'available') {
    outerWhere.push('(available_copies - ready_holds) > 0');
  } else if (availability === 'reserved') {
    outerWhere.push('(available_copies > 0 AND (available_copies - ready_holds) <= 0)');
  } else if (availability === 'out') {
    outerWhere.push('available_copies <= 0');
  } else if (availability !== 'all') {
    throw badRequest('可借状态筛选不正确');
  }
  const outerWhereSql = outerWhere.length ? `WHERE ${outerWhere.join(' AND ')}` : '';
  const total = db
    .prepare(`SELECT COUNT(*) AS count FROM (${baseSql}) x ${outerWhereSql}`)
    .get(...paramsList).count;
  const safePageSize = Math.min(Math.max(Number(params.pageSize) || 12, 1), 48);
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(Number(params.page) || 1, 1), totalPages);
  const sort = params.sort || 'newest';
  const orderMap = {
    newest: 'x.created_at DESC, x.id DESC',
    title: 'x.title COLLATE NOCASE ASC, x.id ASC',
    popular: 'x.loan_count DESC, x.id DESC',
    available: '(x.available_copies - x.ready_holds) DESC, x.id DESC',
  };
  if (!orderMap[sort]) throw badRequest('排序方式不正确');
  const rows = db
    .prepare(
      `SELECT * FROM (${baseSql}) x ${outerWhereSql}
       ORDER BY ${orderMap[sort]}
       LIMIT ? OFFSET ?`,
    )
    .all(...paramsList, safePageSize, (safePage - 1) * safePageSize);
  return {
    items: attachUserStateForRows(db, user, rows),
    pagination: { page: safePage, pageSize: safePageSize, total, totalPages },
  };
}

export function getBookById(db, user, id) {
  const row = db.prepare(`${BOOK_SELECT} WHERE b.id = ? AND b.is_deleted = 0`).get(id);
  if (!row) return null;
  return attachUserStateForRows(db, user, [row])[0];
}

function deriveCoverStyle(title) {
  let sum = 0;
  for (const char of String(title)) sum += char.codePointAt(0);
  return sum % COVER_STYLE_COUNT;
}

function normalizeBookPayload(input, existing, currentYear) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw badRequest('请求内容格式不正确');
  }
  const base = existing
    ? {
        title: existing.title,
        author: existing.author,
        isbn: existing.isbn,
        publisher: existing.publisher,
        publishYear: existing.publish_year,
        category: existing.category,
        description: existing.description,
        callNumber: existing.call_number,
        location: existing.location,
        totalCopies: existing.total_copies,
        priceCents: existing.price_cents,
        coverStyle: existing.cover_style,
      }
    : {
        title: '',
        author: '',
        isbn: '',
        publisher: '',
        publishYear: null,
        category: '',
        description: '',
        callNumber: '',
        location: '',
        totalCopies: 1,
        priceCents: 0,
        coverStyle: null,
      };
  const merged = { ...base };
  for (const key of Object.keys(base)) {
    if (input[key] !== undefined) merged[key] = input[key];
  }

  const title = String(merged.title ?? '').trim();
  if (title.length < 1 || title.length > 120) throw unprocessable('书名长度需为 1–120 个字符');
  const author = String(merged.author ?? '').trim();
  if (author.length < 1 || author.length > 80) throw unprocessable('作者长度需为 1–80 个字符');
  const isbn = normalizeIsbn(merged.isbn);
  if (!isValidIsbn(isbn)) {
    throw unprocessable('ISBN 格式不正确，请输入有效的 ISBN-10 或 ISBN-13');
  }
  const category = String(merged.category ?? '').trim();
  if (!CATEGORIES.includes(category)) throw unprocessable('请选择有效的图书分类');
  const publisher = String(merged.publisher ?? '').trim();
  if (publisher.length > 80) throw unprocessable('出版社名称不能超过 80 个字符');
  const description = String(merged.description ?? '').trim();
  if (description.length > 1200) throw unprocessable('内容简介不能超过 1200 个字符');
  const callNumber = String(merged.callNumber ?? '').trim();
  if (callNumber.length > 60) throw unprocessable('索书号不能超过 60 个字符');
  const location = String(merged.location ?? '').trim();
  if (location.length > 80) throw unprocessable('馆藏地不能超过 80 个字符');

  let publishYear = merged.publishYear;
  if (publishYear === '' || publishYear === null || publishYear === undefined) {
    publishYear = null;
  } else {
    publishYear = Number(publishYear);
    if (!Number.isInteger(publishYear) || publishYear < 1000 || publishYear > currentYear + 1) {
      throw unprocessable(`出版年份需为 1000–${currentYear + 1} 之间的整数`);
    }
  }
  const totalCopies = Number(merged.totalCopies);
  if (!Number.isInteger(totalCopies) || totalCopies < 1 || totalCopies > 500) {
    throw unprocessable('馆藏复本数需为 1–500 之间的整数');
  }
  const priceCents = Number(merged.priceCents);
  if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 50000000) {
    throw unprocessable('图书定价不正确');
  }
  let coverStyle = merged.coverStyle;
  if (coverStyle === null || coverStyle === undefined || coverStyle === '') {
    coverStyle = existing ? existing.cover_style : deriveCoverStyle(title);
  } else {
    coverStyle = Number(coverStyle);
    if (!Number.isInteger(coverStyle) || coverStyle < 0 || coverStyle >= COVER_STYLE_COUNT) {
      throw unprocessable(`封面风格需为 0–${COVER_STYLE_COUNT - 1} 之间的整数`);
    }
  }
  return {
    title,
    author,
    isbn,
    publisher,
    publishYear,
    category,
    description,
    callNumber,
    location,
    totalCopies,
    priceCents,
    coverStyle,
  };
}

function assertIsbnAvailable(db, isbn, excludeId = null) {
  const existing = db
    .prepare('SELECT id, title FROM books WHERE isbn = ? AND is_deleted = 0 AND id <> ?')
    .get(isbn, excludeId ?? -1);
  if (existing) throw conflict(`ISBN 已存在，对应图书《${existing.title}》`);
}

export function createBook(db, actor, input, { clock, ip }) {
  const nowIso = clock.nowIso();
  const currentYear = Number(clock.today().slice(0, 4));
  const data = normalizeBookPayload(input, null, currentYear);
  assertIsbnAvailable(db, data.isbn);
  return withTransaction(db, () => {
    const result = db
      .prepare(
        `INSERT INTO books
          (isbn, title, author, publisher, publish_year, category, description, call_number, location,
           total_copies, price_cents, cover_style, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        data.isbn,
        data.title,
        data.author,
        data.publisher,
        data.publishYear,
        data.category,
        data.description,
        data.callNumber,
        data.location,
        data.totalCopies,
        data.priceCents,
        data.coverStyle,
        nowIso,
        nowIso,
      );
    const bookId = Number(result.lastInsertRowid);
    logAudit(db, {
      actor,
      action: 'book.create',
      entity: 'book',
      entityId: bookId,
      detail: `新增图书《${data.title}》，馆藏 ${data.totalCopies} 册`,
      ip,
      createdAt: nowIso,
    });
    return getBookById(db, actor, bookId);
  });
}

export function updateBook(db, actor, id, input, { clock, ip }) {
  const nowIso = clock.nowIso();
  const currentYear = Number(clock.today().slice(0, 4));
  return withTransaction(db, () => {
    const existing = db.prepare('SELECT * FROM books WHERE id = ? AND is_deleted = 0').get(id);
    if (!existing) throw notFound('图书不存在或已下架');
    const data = normalizeBookPayload(input, existing, currentYear);
    assertIsbnAvailable(db, data.isbn, id);
    const activeLoans = db
      .prepare('SELECT COUNT(*) AS count FROM loans WHERE book_id = ? AND returned_at IS NULL')
      .get(id).count;
    const readyHolds = db
      .prepare("SELECT COUNT(*) AS count FROM reservations WHERE book_id = ? AND status = 'ready'")
      .get(id).count;
    const minimumCopies = activeLoans + readyHolds;
    if (data.totalCopies < minimumCopies) {
      throw conflict(`馆藏复本数不能少于当前在借与预约保留合计的 ${minimumCopies} 册`);
    }
    db.prepare(
      `UPDATE books SET isbn = ?, title = ?, author = ?, publisher = ?, publish_year = ?, category = ?,
         description = ?, call_number = ?, location = ?, total_copies = ?, price_cents = ?, cover_style = ?,
         updated_at = ? WHERE id = ?`,
    ).run(
      data.isbn,
      data.title,
      data.author,
      data.publisher,
      data.publishYear,
      data.category,
      data.description,
      data.callNumber,
      data.location,
      data.totalCopies,
      data.priceCents,
      data.coverStyle,
      nowIso,
      id,
    );
    let promoted = 0;
    if (data.totalCopies > existing.total_copies) {
      promoted = promoteReservations(db, id, clock);
    }
    const changes = [];
    if (data.title !== existing.title) changes.push(`书名：${existing.title} → ${data.title}`);
    if (data.totalCopies !== existing.total_copies) {
      changes.push(`复本数：${existing.total_copies} → ${data.totalCopies}`);
    }
    logAudit(db, {
      actor,
      action: 'book.update',
      entity: 'book',
      entityId: id,
      detail: `更新图书《${data.title}》${changes.length ? `：${changes.join('；')}` : '的馆藏信息'}${promoted ? `，自动通知 ${promoted} 位预约读者` : ''}`,
      ip,
      createdAt: nowIso,
    });
    return getBookById(db, actor, id);
  });
}

export function deleteBook(db, actor, id, { clock, ip }) {
  const nowIso = clock.nowIso();
  return withTransaction(db, () => {
    const existing = db.prepare('SELECT * FROM books WHERE id = ? AND is_deleted = 0').get(id);
    if (!existing) throw notFound('图书不存在或已下架');
    const activeLoans = db
      .prepare('SELECT COUNT(*) AS count FROM loans WHERE book_id = ? AND returned_at IS NULL')
      .get(id).count;
    if (activeLoans > 0) throw conflict('该图书仍有复本在借，暂不能下架');
    const activeReservations = db
      .prepare("SELECT COUNT(*) AS count FROM reservations WHERE book_id = ? AND status IN ('waiting', 'ready')")
      .get(id).count;
    if (activeReservations > 0) throw conflict('该图书仍有进行中的预约，请先处理后再下架');
    db.prepare('UPDATE books SET is_deleted = 1, updated_at = ? WHERE id = ?').run(nowIso, id);
    logAudit(db, {
      actor,
      action: 'book.delete',
      entity: 'book',
      entityId: id,
      detail: `下架图书《${existing.title}》（ISBN ${existing.isbn}）`,
      ip,
      createdAt: nowIso,
    });
    return { id };
  });
}

export function setFavorite(db, userId, bookId, favorite, { clock }) {
  const book = db.prepare('SELECT id FROM books WHERE id = ? AND is_deleted = 0').get(bookId);
  if (!book) throw notFound('图书不存在或已下架');
  if (favorite) {
    db.prepare('INSERT OR IGNORE INTO favorites (user_id, book_id, created_at) VALUES (?, ?, ?)').run(
      userId,
      bookId,
      clock.nowIso(),
    );
  } else {
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND book_id = ?').run(userId, bookId);
  }
  return { bookId, favorited: Boolean(favorite) };
}

function parsePositiveInt(value, fallback) {
  if (value === '' || value === null || value === undefined) return fallback;
  const number = Number(value);
  return number;
}

export function importBooks(db, actor, csvText, { clock, ip }) {
  if (typeof csvText !== 'string' || !csvText.trim()) {
    throw unprocessable('请粘贴 CSV 内容或选择要导入的 CSV 文件');
  }
  const rows = parseCsv(csvText);
  if (rows.length === 0) throw unprocessable('CSV 文件中没有内容');
  const headers = rows[0].map((header) => header.trim());
  const mappedHeaders = headers.map((header) => IMPORT_HEADER_MAP[header] || null);
  const required = [
    ['书名', 'title'],
    ['作者', 'author'],
    ['ISBN', 'isbn'],
    ['分类', 'category'],
  ];
  const missing = required.filter(([, field]) => !mappedHeaders.includes(field)).map(([label]) => label);
  if (missing.length) throw unprocessable(`CSV 缺少必要列：${missing.join('、')}`);
  const dataRows = rows.slice(1);
  if (dataRows.length === 0) throw unprocessable('CSV 中没有可导入的数据行');
  if (dataRows.length > 500) throw unprocessable('单次最多导入 500 行图书数据');

  const nowIso = clock.nowIso();
  const currentYear = Number(clock.today().slice(0, 4));
  const errors = [];
  const validRows = [];
  const seenIsbns = new Set();
  const checkExisting = db.prepare('SELECT id, title FROM books WHERE isbn = ? AND is_deleted = 0');

  dataRows.forEach((row, index) => {
    const rowNumber = index + 2;
    try {
      const raw = {};
      headers.forEach((header, columnIndex) => {
        const field = mappedHeaders[columnIndex];
        if (field) raw[field] = row[columnIndex] ?? '';
      });
      const priceYuan = raw.priceYuan === undefined ? '' : String(raw.priceYuan).trim();
      let priceCents = 0;
      if (priceYuan !== '') {
        const price = Number(priceYuan);
        if (!Number.isFinite(price) || price < 0) throw unprocessable('单价格式不正确');
        priceCents = Math.round(price * 100);
      }
      const data = normalizeBookPayload(
        {
          title: raw.title ?? '',
          author: raw.author ?? '',
          isbn: raw.isbn ?? '',
          category: raw.category ?? '',
          publisher: raw.publisher ?? '',
          publishYear: parsePositiveInt(raw.publishYear, null),
          callNumber: raw.callNumber ?? '',
          location: raw.location ?? '',
          totalCopies: parsePositiveInt(raw.totalCopies, 1),
          priceCents,
          description: raw.description ?? '',
          coverStyle: parsePositiveInt(raw.coverStyle, null),
        },
        null,
        currentYear,
      );
      const existing = checkExisting.get(data.isbn);
      if (existing) throw conflict(`ISBN 已存在，对应图书《${existing.title}》`);
      if (seenIsbns.has(data.isbn)) throw conflict('CSV 内存在重复的 ISBN');
      seenIsbns.add(data.isbn);
      validRows.push(data);
    } catch (error) {
      errors.push({ row: rowNumber, message: error.message || '数据格式不正确' });
    }
  });

  let imported = 0;
  if (validRows.length > 0) {
    withTransaction(db, () => {
      const insert = db.prepare(
        `INSERT INTO books
          (isbn, title, author, publisher, publish_year, category, description, call_number, location,
           total_copies, price_cents, cover_style, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const data of validRows) {
        insert.run(
          data.isbn,
          data.title,
          data.author,
          data.publisher,
          data.publishYear,
          data.category,
          data.description,
          data.callNumber,
          data.location,
          data.totalCopies,
          data.priceCents,
          data.coverStyle,
          nowIso,
          nowIso,
        );
        imported += 1;
      }
      logAudit(db, {
        actor,
        action: 'book.import',
        entity: 'book',
        entityId: null,
        detail: `批量导入图书：成功 ${imported} 种，跳过 ${dataRows.length - imported} 行`,
        ip,
        createdAt: nowIso,
      });
    });
  }
  return {
    total: dataRows.length,
    imported,
    skipped: dataRows.length - imported,
    errors: errors.slice(0, 50),
    errorsTruncated: errors.length > 50,
  };
}

export function importTemplateCsv() {
  const samples = [
    [
      '示例图书·图书馆使用指南',
      '墨卷馆员',
      isbn13FromBody('978700009001'),
      '教育学习',
      '墨卷出版社',
      2026,
      'G252.0/01',
      '三楼·教育阅览区 K 区',
      2,
      '45.00',
      '用于演示批量导入功能的示例书目，可在导入后自由修改或删除。',
      1,
    ],
    [
      '示例图书·高效阅读方法',
      '墨卷馆员',
      isbn13FromBody('978700009002'),
      '教育学习',
      '墨卷出版社',
      2026,
      'G792/01',
      '三楼·教育阅览区 K 区',
      3,
      '36.50',
      '一本介绍阅读方法与笔记习惯的示例图书。',
      3,
    ],
    [
      '示例图书·数据思维入门',
      '墨卷馆员',
      isbn13FromBody('978700009003'),
      '计算机',
      '墨卷出版社',
      2026,
      'TP274/01',
      '四楼·科技阅览区 E 区',
      2,
      '59.80',
      '一本帮助初学者建立数据思维的示例图书。',
      0,
    ],
  ];
  return toCsv(BOOK_CSV_HEADERS, samples);
}

export function exportBooksCsv(db, { clock }) {
  const rows = db
    .prepare(
      `${BOOK_SELECT} WHERE b.is_deleted = 0
       ORDER BY b.id ASC`,
    )
    .all();
  const headers = [...BOOK_CSV_HEADERS, '可借复本'];
  const data = rows.map((row) => {
    const book = mapBookRow(row);
    return [
      book.title,
      book.author,
      book.isbn,
      book.category,
      book.publisher,
      book.publishYear ?? '',
      book.callNumber,
      book.location,
      book.totalCopies,
      (book.priceCents / 100).toFixed(2),
      book.description,
      book.coverStyle,
      book.availableCopies,
    ];
  });
  return toCsv(headers, data);
}
