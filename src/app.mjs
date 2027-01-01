import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './database.mjs';
import { AppError, badRequest, conflict, forbidden, notFound, unauthorized, unprocessable } from './errors.mjs';
import { APP_VERSION, CATEGORIES, ROLES } from './constants.mjs';
import { makeClock, dateStringInTimeZone, DAY_MS } from './time.mjs';
import { getSettings, publicSettings, updateSettings } from './settings.mjs';
import { parseCookies, randomToken, sha256, verifyPassword } from './security.mjs';
import { logAudit, mapAudit } from './audit.mjs';
import { createNotification, mapNotification } from './notifications.mjs';
import { toCsv } from './csv.mjs';
import {
  changePassword,
  createUser,
  deleteExpiredSessions,
  getUserById,
  listUsers,
  mapUser,
  registerReader,
  resetUserPassword,
  sessionDays,
  setUserStatus,
  updateProfile,
  updateUser,
} from './users.mjs';
import {
  createBook,
  deleteBook,
  exportBooksCsv,
  getBookById,
  importBooks,
  importTemplateCsv,
  listBooks,
  setFavorite,
  updateBook,
} from './books.mjs';
import {
  borrowBook,
  cancelReservation,
  createReservation,
  exportLoanRows,
  listLoans,
  listReservations,
  renewLoan,
  returnLoan,
  settleFine,
  sweepReservations,
} from './loans.mjs';
import {
  createAnnouncement,
  deleteAnnouncement,
  listAnnouncements,
  updateAnnouncement,
} from './announcements.mjs';
import { getPublicOverview, getReaderOverview, getStaffOverview } from './stats.mjs';

const __filename = fileURLToPath(import.meta.url);
const PROJECT_ROOT = path.resolve(path.dirname(__filename), '..');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const COOKIE_NAME = 'mj_session';
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const STAFF = ['admin', 'librarian'];

function intParam(value, fallback = 1) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function requireId(params, index = 0, label = '编号') {
  const value = Number(params[index]);
  if (!Number.isInteger(value) || value <= 0) throw badRequest(`${label}不正确`);
  return value;
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function originCheck(req, trustProxy) {
  const site = req.headers['sec-fetch-site'];
  if (site === 'cross-site') {
    throw forbidden('请求来源校验失败，请刷新页面后重试', 'ORIGIN_MISMATCH');
  }
  const origin = req.headers.origin;
  if (!origin) return;
  let originHost;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw forbidden('请求来源校验失败，请刷新页面后重试', 'ORIGIN_MISMATCH');
  }
  const allowedHosts = new Set();
  if (req.headers.host) allowedHosts.add(req.headers.host);
  if (trustProxy && typeof req.headers['x-forwarded-host'] === 'string') {
    for (const host of req.headers['x-forwarded-host'].split(',')) {
      if (host.trim()) allowedHosts.add(host.trim());
    }
  }
  if (!allowedHosts.has(originHost)) {
    throw forbidden('请求来源校验失败，请刷新页面后重试', 'ORIGIN_MISMATCH');
  }
}

async function readJsonBody(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      throw new AppError(413, '请求内容过大，请精简后再试', 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, '请求内容不是有效的 JSON', 'INVALID_JSON');
  }
}

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  );
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const text = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(text));
  res.end(text);
}

function sendDownload(res, { filename, contentType, content }) {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  res.statusCode = 200;
  res.setHeader('Content-Type', contentType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', buffer.length);
  res.end(buffer);
}

function serveStatic(req, res, publicDir, pathname) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Method Not Allowed');
    return;
  }
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }
  if (rel === '/') rel = '/index.html';
  if (rel === '/favicon.ico') rel = '/favicon.svg';
  const filePath = path.resolve(publicDir, `.${rel}`);
  if (filePath !== publicDir && !filePath.startsWith(`${publicDir}${path.sep}`)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    stat = null;
  }
  if (!stat || !stat.isFile()) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>页面不存在 · 墨卷图书馆</title><body style="font-family:system-ui;padding:48px;color:#1c2a23;background:#f4f0e6"><h1>404</h1><p>这个页面不在书架上。</p><p><a href="/" style="color:#1f4d3d">返回墨卷图书馆</a></p></body></html>');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  res.setHeader('Content-Length', stat.size);
  res.setHeader('Cache-Control', ext === '.html' ? 'no-cache' : 'public, max-age=0, must-revalidate');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath)
    .on('error', () => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end('Internal Server Error');
      } else {
        res.destroy();
      }
    })
    .pipe(res);
}

function buildRoutes(handlers) {
  const routes = [];
  const route = (method, pattern, roles, handler, options = {}) => {
    routes.push({ method, regex: pattern, roles, handler, ...options });
  };

  // ---------- Public and authentication ----------
  route('GET', /^\/api\/health$/, null, ({ clock }) => ({
    status: 'ok',
    version: APP_VERSION,
    time: clock.nowIso(),
  }));
  route('GET', /^\/api\/public\/settings$/, null, ({ db }) => ({
    ...publicSettings(getSettings(db), { categories: CATEGORIES }),
    version: APP_VERSION,
  }));
  route('GET', /^\/api\/public\/overview$/, null, ({ db }) => getPublicOverview(db));
  route('POST', /^\/api\/auth\/login$/, null, (c) => handlers.login(c));
  route('POST', /^\/api\/auth\/register$/, null, (c) => handlers.register(c));
  route('POST', /^\/api\/auth\/logout$/, null, (c) => handlers.logout(c));
  route('GET', /^\/api\/auth\/me$/, 'any', ({ db, user, clock }) => ({
    user: getUserById(db, user.id, clock.today()),
  }));

  // ---------- Profile ----------
  route('PUT', /^\/api\/profile$/, 'any', ({ db, user, body, clock, ip }) => ({
    user: updateProfile(db, user, body, { clock, ip }),
  }));
  route('POST', /^\/api\/profile\/password$/, 'any', ({ db, user, body, sessionHash, clock, ip }) => {
    changePassword(db, user, body.currentPassword, body.newPassword, sessionHash, { clock, ip });
    return { success: true };
  });

  // ---------- Books and favorites ----------
  route('GET', /^\/api\/books$/, 'any', ({ db, user, query }) => listBooks(db, user, {
    q: query.get('q') || '',
    category: query.get('category') || '',
    availability: query.get('availability') || 'all',
    sort: query.get('sort') || 'newest',
    page: intParam(query.get('page'), 1),
    pageSize: intParam(query.get('pageSize'), 12),
  }));
  route('GET', /^\/api\/favorites$/, ['reader'], ({ db, user, query }) => listBooks(db, user, {
    q: query.get('q') || '',
    category: query.get('category') || '',
    availability: query.get('availability') || 'all',
    sort: query.get('sort') || 'newest',
    page: intParam(query.get('page'), 1),
    pageSize: intParam(query.get('pageSize'), 10),
    favoritesOnly: true,
  }));
  route('GET', /^\/api\/books\/import-template$/, STAFF, () => ({
    download: {
      filename: '图书批量导入模板.csv',
      contentType: 'text/csv; charset=utf-8',
      content: importTemplateCsv(),
    },
  }));
  route(
    'POST',
    /^\/api\/books\/import$/,
    STAFF,
    ({ db, user, body, clock, ip }) => importBooks(db, user, body.csv, { clock, ip }),
    { bodyLimit: 6 * 1024 * 1024 },
  );
  route('POST', /^\/api\/books$/, STAFF, ({ db, user, body, clock, ip }) => ({
    book: createBook(db, user, body, { clock, ip }),
  }));
  route('GET', /^\/api\/books\/(\d+)$/, 'any', ({ db, user, params }) => {
    const book = getBookById(db, user, requireId(params, 0, '图书编号'));
    if (!book) throw notFound('图书不存在或已下架');
    return { book };
  });
  route('PUT', /^\/api\/books\/(\d+)$/, STAFF, ({ db, user, params, body, clock, ip }) => ({
    book: updateBook(db, user, requireId(params, 0, '图书编号'), body, { clock, ip }),
  }));
  route('DELETE', /^\/api\/books\/(\d+)$/, STAFF, ({ db, user, params, clock, ip }) => {
    deleteBook(db, user, requireId(params, 0, '图书编号'), { clock, ip });
    return { success: true };
  });
  route('POST', /^\/api\/books\/(\d+)\/favorite$/, ['reader'], ({ db, user, params, clock }) =>
    setFavorite(db, user.id, requireId(params, 0, '图书编号'), true, { clock }),
  );
  route('DELETE', /^\/api\/books\/(\d+)\/favorite$/, ['reader'], ({ db, user, params, clock }) =>
    setFavorite(db, user.id, requireId(params, 0, '图书编号'), false, { clock }),
  );

  // ---------- Circulation ----------
  route('GET', /^\/api\/loans$/, 'any', ({ db, user, query, clock }) =>
    listLoans(
      db,
      user,
      {
        status: query.get('status') || 'all',
        q: query.get('q') || '',
        userId: query.get('userId') ? intParam(query.get('userId'), 0) : null,
        page: intParam(query.get('page'), 1),
        pageSize: intParam(query.get('pageSize'), 8),
      },
      { clock },
    ),
  );
  route('POST', /^\/api\/loans$/, 'any', ({ db, user, body, clock, ip }) => ({
    loan: borrowBook(db, user, body, { clock, ip }),
  }));
  route('POST', /^\/api\/loans\/(\d+)\/return$/, 'any', ({ db, user, params, clock, ip }) => ({
    loan: returnLoan(db, user, requireId(params, 0, '借阅编号'), { clock, ip }),
  }));
  route('POST', /^\/api\/loans\/(\d+)\/renew$/, 'any', ({ db, user, params, clock, ip }) => ({
    loan: renewLoan(db, user, requireId(params, 0, '借阅编号'), { clock, ip }),
  }));
  route('POST', /^\/api\/loans\/(\d+)\/fine$/, STAFF, ({ db, user, params, body, clock, ip }) => ({
    loan: settleFine(db, user, requireId(params, 0, '借阅编号'), body.action, { clock, ip }),
  }));
  route('GET', /^\/api\/reservations$/, 'any', ({ db, user, query, clock }) =>
    listReservations(
      db,
      user,
      {
        scope: query.get('scope') || 'all',
        q: query.get('q') || '',
        page: intParam(query.get('page'), 1),
        pageSize: intParam(query.get('pageSize'), 8),
      },
      { clock },
    ),
  );
  route('POST', /^\/api\/reservations$/, ['reader'], ({ db, user, body, clock, ip }) => ({
    reservation: createReservation(db, user.id, body.bookId, { clock, ip }),
  }));
  route('POST', /^\/api\/reservations\/(\d+)\/cancel$/, 'any', ({ db, user, params, clock, ip }) => ({
    reservation: cancelReservation(db, user, requireId(params, 0, '预约编号'), { clock, ip }),
  }));

  // ---------- Users ----------
  route('GET', /^\/api\/users$/, STAFF, ({ db, user, query, clock }) => {
    let role = query.get('role') || '';
    if (user.role === 'librarian') role = 'reader';
    return listUsers(db, {
      role,
      status: query.get('status') || '',
      q: query.get('q') || '',
      page: intParam(query.get('page'), 1),
      pageSize: intParam(query.get('pageSize'), 8),
      today: clock.today(),
    });
  });
  route('POST', /^\/api\/users$/, ['admin'], ({ db, user, body, clock, ip }) => ({
    user: createUser(db, user, body, { clock, ip }),
  }));
  route('PUT', /^\/api\/users\/(\d+)$/, ['admin'], ({ db, user, params, body, clock }) => ({
    user: updateUser(db, user, requireId(params, 0, '用户编号'), body, { clock }),
  }));
  route('POST', /^\/api\/users\/(\d+)\/status$/, ['admin'], ({ db, user, params, body, clock, ip }) => ({
    user: setUserStatus(db, user, requireId(params, 0, '用户编号'), body.status, { clock, ip }),
  }));
  route(
    'POST',
    /^\/api\/users\/(\d+)\/reset-password$/,
    ['admin'],
    ({ db, user, params, body, clock, ip }) => {
      resetUserPassword(db, user, requireId(params, 0, '用户编号'), body.newPassword, { clock, ip });
      return { success: true };
    },
  );

  // ---------- Announcements ----------
  route('GET', /^\/api\/announcements$/, 'any', ({ db }) => ({ items: listAnnouncements(db) }));
  route('POST', /^\/api\/announcements$/, STAFF, ({ db, user, body, clock, ip }) => ({
    announcement: createAnnouncement(db, user, body, { clock, ip }),
  }));
  route('PUT', /^\/api\/announcements\/(\d+)$/, STAFF, ({ db, user, params, body, clock, ip }) => ({
    announcement: updateAnnouncement(db, user, requireId(params, 0, '公告编号'), body, { clock, ip }),
  }));
  route('DELETE', /^\/api\/announcements\/(\d+)$/, STAFF, ({ db, user, params, clock, ip }) => {
    deleteAnnouncement(db, user, requireId(params, 0, '公告编号'), { clock, ip });
    return { success: true };
  });

  // ---------- Notifications ----------
  route('GET', /^\/api\/notifications$/, 'any', ({ db, user }) => {
    const items = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30')
      .all(user.id)
      .map(mapNotification);
    const unreadCount = db
      .prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(user.id).count;
    return { items, unreadCount };
  });
  route('POST', /^\/api\/notifications\/read-all$/, 'any', ({ db, user }) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(user.id);
    return { success: true };
  });
  route('POST', /^\/api\/notifications\/(\d+)\/read$/, 'any', ({ db, user, params }) => {
    const id = requireId(params, 0, '消息编号');
    const result = db
      .prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
      .run(id, user.id);
    if (result.changes === 0) throw notFound('消息不存在');
    return { success: true };
  });

  // ---------- Statistics and reports ----------
  route('GET', /^\/api\/stats\/overview$/, STAFF, ({ db, query, clock }) =>
    getStaffOverview(db, {
      months: intParam(query.get('months'), 6),
      clock,
    }),
  );
  route('GET', /^\/api\/reader\/overview$/, ['reader'], ({ db, user, clock }) =>
    getReaderOverview(db, user, { clock }),
  );

  // ---------- Audit logs ----------
  route('GET', /^\/api\/audit-logs$/, ['admin'], ({ db, query }) => {
    const entity = String(query.get('entity') || '').trim();
    const q = String(query.get('q') || '').trim();
    const where = [];
    const params = [];
    if (entity) {
      where.push('entity = ?');
      params.push(entity);
    }
    if (q) {
      const like = `%${escapeLike(q)}%`;
      where.push(
        "(actor_name LIKE ? ESCAPE '\\' OR detail LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\' OR ip LIKE ? ESCAPE '\\')",
      );
      params.push(like, like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT COUNT(*) AS count FROM audit_logs ${whereSql}`).get(...params).count;
    const pageSize = Math.min(Math.max(intParam(query.get('pageSize'), 12), 1), 50);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(Math.max(intParam(query.get('page'), 1), 1), totalPages);
    const items = db
      .prepare(
        `SELECT * FROM audit_logs ${whereSql}
         ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, (page - 1) * pageSize)
      .map(mapAudit);
    return { items, pagination: { page, pageSize, total, totalPages } };
  });

  // ---------- Settings ----------
  route('GET', /^\/api\/settings$/, ['admin'], ({ db, clock }) => ({
    ...getSettings(db),
    categories: CATEGORIES,
    system: systemInfo(db, clock),
  }));
  route('PUT', /^\/api\/settings$/, ['admin'], ({ db, user, body, clock, ip }) => {
    const current = getSettings(db);
    const updated = updateSettings(db, current, body);
    logAudit(db, {
      actor: user,
      action: 'settings.update',
      entity: 'settings',
      entityId: null,
      detail: '更新系统设置与借阅规则',
      ip,
      createdAt: clock.nowIso(),
    });
    return {
      settings: {
        ...updated,
        categories: CATEGORIES,
        system: systemInfo(db, clock),
      },
    };
  });

  // ---------- Export ----------
  route('GET', /^\/api\/export\/books\.csv$/, STAFF, ({ db, clock }) => ({
    download: {
      filename: '图书目录.csv',
      contentType: 'text/csv; charset=utf-8',
      content: exportBooksCsv(db, { clock }),
    },
  }));
  route('GET', /^\/api\/export\/loans\.csv$/, STAFF, ({ db, clock }) => ({
    download: {
      filename: '借阅记录.csv',
      contentType: 'text/csv; charset=utf-8',
      content: toCsv(
        ['借阅编号', '图书名称', 'ISBN', '读者姓名', '读者证号', '借出日期', '应还日期', '归还日期', '状态', '续借次数', '逾期天数', '罚金（元）', '罚金状态'],
        exportLoanRows(db, { clock }),
      ),
    },
  }));
  route('GET', /^\/api\/export\/readers\.csv$/, ['admin'], ({ db, clock }) => ({
    download: {
      filename: '用户清单.csv',
      contentType: 'text/csv; charset=utf-8',
      content: buildReadersCsv(db, clock),
    },
  }));

  return routes;
}

function systemInfo(db, clock) {
  const dataFile = db.prepare('PRAGMA database_list').all().find((row) => row.name === 'main')?.file || '';
  return {
    version: APP_VERSION,
    node: process.version,
    storage: 'SQLite (WAL)',
    timezone: clock.timeZone,
    dataFile: dataFile ? path.basename(dataFile) : 'library.db',
  };
}

function buildReadersCsv(db, clock) {
  const today = clock.today();
  const rows = db
    .prepare(
      `SELECT u.*,
         (SELECT COUNT(*) FROM loans l WHERE l.user_id = u.id AND l.returned_at IS NULL) AS active_loans,
         (SELECT COUNT(*) FROM loans l WHERE l.user_id = u.id AND l.returned_at IS NULL AND l.due_date < ?) AS overdue_loans,
         (SELECT COALESCE(SUM(l.fine_cents), 0) FROM loans l WHERE l.user_id = u.id AND l.fine_status = 'unpaid') AS unpaid_fines_cents
       FROM users u ORDER BY u.id ASC`,
    )
    .all(today)
    .map((row) => mapUser(row));
  const headers = [
    '姓名',
    '用户名',
    '邮箱',
    '电话',
    '角色',
    '读者证号',
    '状态',
    '当前在借',
    '逾期数量',
    '待缴罚金（元）',
    '注册时间',
  ];
  return toCsv(
    headers,
    rows.map((user) => [
      user.name,
      user.username,
      user.email,
      user.phone,
      { admin: '管理员', librarian: '馆员', reader: '读者' }[user.role],
      user.cardNumber || '',
      user.status === 'active' ? '正常' : '已停用',
      user.activeLoans,
      user.overdueLoans,
      (user.unpaidFinesCents / 100).toFixed(2),
      dateStringInTimeZone(new Date(user.createdAt), clock.timeZone),
    ]),
  );
}

export function createApp(options = {}) {
  const clock = options.clock || makeClock(options.now || (() => new Date()), options.timeZone || 'Asia/Shanghai');
  const dataDir = options.dataDir || path.join(PROJECT_ROOT, 'data');
  const seedDemo = options.seedDemo !== undefined ? options.seedDemo : true;
  const secureCookies = options.secureCookies !== undefined ? options.secureCookies : false;
  const trustProxy = options.trustProxy !== undefined ? options.trustProxy : false;
  const quiet = options.quiet !== undefined ? options.quiet : false;
  const db = openDatabase({
    dataDir,
    seedDemo,
    admin: options.admin || {},
    clock,
    quiet,
  });
  const routes = buildRoutes({ login: handleLogin, register: handleRegister, logout: handleLogout });
  const loginFailures = new Map();
  const sessionMaxAgeSeconds = sessionDays() * 24 * 60 * 60;

  function getIp(req) {
    if (trustProxy) {
      const forwarded = req.headers['x-forwarded-for'];
      if (typeof forwarded === 'string' && forwarded.trim()) {
        return forwarded.split(',')[0].trim();
      }
    }
    return String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  }

  function sessionCookie(token, maxAgeSeconds) {
    const parts = [
      `${COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${maxAgeSeconds}`,
    ];
    if (secureCookies) parts.push('Secure');
    return parts.join('; ');
  }

  function issueSession(userId, req, res) {
    const now = clock.now();
    const token = randomToken(32);
    const tokenHash = sha256(token);
    const expiresAt = new Date(now.getTime() + sessionMaxAgeSeconds * 1000).toISOString();
    deleteExpiredSessions(db, now.toISOString());
    db.prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      tokenHash,
      userId,
      now.toISOString(),
      expiresAt,
      getIp(req),
      String(req.headers['user-agent'] || '').slice(0, 200),
    );
    res.setHeader('Set-Cookie', sessionCookie(token, sessionMaxAgeSeconds));
    return tokenHash;
  }

  function resolveSession(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[COOKIE_NAME];
    if (!token) return null;
    const tokenHash = sha256(token);
    const row = db
      .prepare(
        `SELECT s.token_hash, s.expires_at, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
      )
      .get(tokenHash);
    if (!row) return null;
    if (row.expires_at <= clock.nowIso()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    if (row.status !== 'active') {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
      return null;
    }
    return { user: mapUser(row), sessionHash: tokenHash };
  }

  function assertLoginAllowed(ip) {
    const entry = loginFailures.get(ip);
    if (!entry) return;
    const now = Date.now();
    if (now - entry.first > RATE_WINDOW_MS) {
      loginFailures.delete(ip);
      return;
    }
    if (entry.blockedUntil > now) {
      throw new AppError(429, '登录尝试过于频繁，请 10 分钟后再试', 'RATE_LIMITED');
    }
  }

  function recordLoginFailure(ip) {
    const now = Date.now();
    let entry = loginFailures.get(ip);
    if (!entry || now - entry.first > RATE_WINDOW_MS) {
      entry = { count: 0, first: now, blockedUntil: 0 };
    }
    entry.count += 1;
    if (entry.count >= MAX_LOGIN_FAILURES) entry.blockedUntil = now + RATE_WINDOW_MS;
    loginFailures.set(ip, entry);
    if (loginFailures.size > 1000) {
      for (const [key, value] of loginFailures) {
        if (now - value.first > RATE_WINDOW_MS) loginFailures.delete(key);
      }
    }
  }

  function handleLogin({ db: database, body, req, res, ip, clock: appClock }) {
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) throw unprocessable('请输入账号和密码');
    assertLoginAllowed(ip);
    const row = database
      .prepare('SELECT * FROM users WHERE username = ? OR email = ?')
      .get(username, username.toLowerCase());
    if (!row || !verifyPassword(password, row.password_hash)) {
      recordLoginFailure(ip);
      throw unauthorized('账号或密码不正确');
    }
    if (row.status !== 'active') {
      throw forbidden('账号已被停用，请联系管理员');
    }
    loginFailures.delete(ip);
    const nowIso = appClock.nowIso();
    database.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso, row.id);
    issueSession(row.id, req, res);
    logAudit(database, {
      actor: { id: row.id, name: row.name, role: row.role },
      action: 'auth.login',
      entity: 'auth',
      entityId: row.id,
      detail: `${row.name} 登录系统`,
      ip,
      createdAt: nowIso,
    });
    return { user: getUserById(database, row.id, appClock.today()) };
  }

  function handleRegister({ db: database, body, req, res, ip, clock: appClock }) {
    const settings = getSettings(database);
    if (!settings.allowRegistration) {
      throw forbidden('当前暂未开放读者自助注册，请联系馆员开通账号');
    }
    const user = registerReader(database, body || {}, { clock: appClock, ip });
    issueSession(user.id, req, res);
    return { user };
  }

  function handleLogout({ db: database, user, sessionHash, req, res, ip, clock: appClock }) {
    if (sessionHash) database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sessionHash);
    if (user) {
      logAudit(database, {
        actor: user,
        action: 'auth.logout',
        entity: 'auth',
        entityId: user.id,
        detail: `${user.name} 退出登录`,
        ip,
        createdAt: appClock.nowIso(),
      });
    }
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    return { success: true };
  }

  async function handleRequest(req, res) {
    applySecurityHeaders(res);
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      sendJson(res, 400, { error: { code: 'BAD_REQUEST', message: '请求地址不正确' } });
      return;
    }
    const pathname = url.pathname;
    if (!pathname.startsWith('/api/')) {
      serveStatic(req, res, PUBLIC_DIR, pathname);
      return;
    }
    const ip = getIp(req);
    try {
      if (!['GET', 'HEAD'].includes(req.method)) originCheck(req, trustProxy);
      const session = resolveSession(req);
      const candidates = routes.filter((entry) => entry.regex.test(pathname));
      if (candidates.length === 0) throw notFound('接口不存在');
      const matched = candidates.find((entry) => entry.method === req.method);
      if (!matched) {
        res.setHeader('Allow', [...new Set(candidates.map((entry) => entry.method))].join(', '));
        throw new AppError(405, '请求方法不被支持', 'METHOD_NOT_ALLOWED');
      }
      if (matched.roles !== null) {
        if (!session) throw unauthorized();
        if (matched.roles !== 'any' && !matched.roles.includes(session.user.role)) {
          throw forbidden();
        }
      }
      let body = {};
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        const contentLength = Number(req.headers['content-length'] || '0');
        if (contentLength > 0 || req.headers['transfer-encoding']) {
          body = await readJsonBody(req, matched.bodyLimit || 2 * 1024 * 1024);
        }
      }
      if (session) {
        try {
          sweepReservations(db, clock);
        } catch (error) {
          if (!quiet) console.error('[墨卷] 清理过期预约失败：', error.message);
        }
      }
      const match = matched.regex.exec(pathname);
      const result = await matched.handler({
        req,
        res,
        params: match.slice(1),
        query: url.searchParams,
        body: body && typeof body === 'object' && !Array.isArray(body) ? body : {},
        user: session?.user || null,
        sessionHash: session?.sessionHash || null,
        ip,
        db,
        clock,
      });
      if (result && result.download) {
        sendDownload(res, result.download);
      } else {
        sendJson(res, 200, result ?? { success: true });
      }
    } catch (error) {
      if (error instanceof AppError) {
        sendJson(res, error.status, {
          error: { code: error.code || 'ERROR', message: error.message },
        });
      } else {
        if (!quiet) console.error('[墨卷] 未处理的服务器错误：', error);
        sendJson(res, 500, {
          error: { code: 'INTERNAL_ERROR', message: '服务器开小差了，请稍后再试' },
        });
      }
    }
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      if (!quiet) console.error('[墨卷] 请求处理失败：', error);
      if (!res.headersSent) {
        sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: '服务器暂时无法处理请求' } });
      } else {
        res.destroy();
      }
    });
  });

  return {
    server,
    db,
    clock,
    secureCookies,
    env: { dataDir, seedDemo, quiet, trustProxy },
    listen(port = 0, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        const onError = (error) => reject(error);
        server.once('error', onError);
        server.listen(port, host, () => {
          server.removeListener('error', onError);
          resolve(server.address());
        });
      });
    },
    async close() {
      if (server.listening) {
        await new Promise((resolve) => server.close(() => resolve()));
      }
      try {
        db.close();
      } catch {
        // already closed
      }
    },
  };
}

export { PROJECT_ROOT };
