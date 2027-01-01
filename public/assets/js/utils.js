export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const escapeAttr = escapeHtml;

function pad(value) {
  return String(value).padStart(2, '0');
}

function dateParts(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return { y, m, d, hh: 0, mm: 0 };
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return {
    y: date.getFullYear(),
    m: date.getMonth() + 1,
    d: date.getDate(),
    hh: date.getHours(),
    mm: date.getMinutes(),
  };
}

export function fmtDate(value) {
  const p = dateParts(value);
  return p ? `${p.y}.${pad(p.m)}.${pad(p.d)}` : '—';
}

export function fmtDateCN(value, { year = false } = {}) {
  const p = dateParts(value);
  if (!p) return '—';
  return `${year ? `${p.y}年` : ''}${p.m}月${p.d}日`;
}

export function fmtDateTime(value) {
  const p = dateParts(value);
  if (!p) return '—';
  return `${p.y}.${pad(p.m)}.${pad(p.d)} ${pad(p.hh)}:${pad(p.mm)}`;
}

export function fmtDateTimeCN(value, { year = false } = {}) {
  const p = dateParts(value);
  if (!p) return '—';
  return `${year ? `${p.y}年` : ''}${p.m}月${p.d}日 ${pad(p.hh)}:${pad(p.mm)}`;
}

export function timeAgo(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const diff = Date.now() - date.getTime();
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 48 * 60 * 60 * 1000) return '昨天';
  if (diff < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)} 天前`;
  const now = new Date();
  return fmtDateCN(value, { year: date.getFullYear() !== now.getFullYear() });
}

export function fmtYuan(cents, { symbol = true } = {}) {
  const value = (Number(cents || 0) / 100).toFixed(2);
  return symbol ? `¥${value}` : value;
}

export function fmtNumber(value) {
  return Number(value || 0).toLocaleString('zh-CN');
}

export function debounce(fn, wait = 280) {
  let timer = null;
  const wrapped = (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      fn(...args);
    }, wait);
  };
  wrapped.cancel = () => {
    window.clearTimeout(timer);
    timer = null;
  };
  return wrapped;
}

export function hashIndex(value, mod = 8) {
  let hash = 0;
  for (const char of String(value || '')) hash = (hash * 31 + char.codePointAt(0)) % 9973;
  return hash % mod;
}

export function avatarClass(name) {
  return `av-${hashIndex(name, 8)}`;
}

export function avatarText(name) {
  const text = String(name || '').trim();
  if (!text) return '读';
  if (/[\u3400-\u9fff]/.test(text)) return text.slice(0, 1);
  const parts = text.split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

export function roleLabel(role) {
  return { admin: '管理员', librarian: '馆员', reader: '读者', system: '系统' }[role] || role || '—';
}

export function loanStatusMeta(status) {
  switch (status) {
    case 'overdue':
      return { label: '已逾期', className: 'badge-danger' };
    case 'due_soon':
      return { label: '即将到期', className: 'badge-warning' };
    case 'returned':
      return { label: '已归还', className: 'badge-neutral' };
    default:
      return { label: '借阅中', className: 'badge-success' };
  }
}

export function reservationStatusMeta(status) {
  switch (status) {
    case 'ready':
      return { label: '已到书 · 待取', className: 'badge-success' };
    case 'waiting':
      return { label: '排队中', className: 'badge-info' };
    case 'fulfilled':
      return { label: '已借出', className: 'badge-neutral' };
    case 'cancelled':
      return { label: '已取消', className: 'badge-neutral' };
    case 'expired':
      return { label: '已过期', className: 'badge-warning' };
    default:
      return { label: status || '—', className: 'badge-neutral' };
  }
}

export function fineStatusMeta(status) {
  switch (status) {
    case 'unpaid':
      return { label: '待缴', className: 'badge-danger' };
    case 'paid':
      return { label: '已缴', className: 'badge-success' };
    case 'waived':
      return { label: '已免除', className: 'badge-violet' };
    case 'accrued':
      return { label: '预计罚金', className: 'badge-warning' };
    default:
      return { label: '无罚金', className: 'badge-neutral' };
  }
}

export function auditEntityMeta(entity) {
  return (
    {
      book: { label: '图书', icon: 'book' },
      loan: { label: '借阅', icon: 'swap' },
      reservation: { label: '预约', icon: 'bookmark' },
      user: { label: '用户', icon: 'user' },
      auth: { label: '认证', icon: 'shield' },
      announcement: { label: '公告', icon: 'megaphone' },
      settings: { label: '系统', icon: 'settings' },
    }[entity] || { label: '系统', icon: 'activity' }
  );
}

const ACTION_LABELS = {
  'system.seed': '系统初始化',
  'auth.login': '登录系统',
  'auth.logout': '退出登录',
  'auth.register': '读者注册',
  'auth.password_change': '修改密码',
  'profile.update': '更新资料',
  'user.create': '新增用户',
  'user.update': '编辑用户',
  'user.status': '变更状态',
  'user.reset_password': '重置密码',
  'book.create': '新增图书',
  'book.update': '编辑图书',
  'book.delete': '下架图书',
  'book.import': '批量导入',
  'loan.create': '办理借阅',
  'loan.return': '归还图书',
  'loan.renew': '办理续借',
  'fine.pay': '收取罚金',
  'fine.waive': '免除罚金',
  'reservation.create': '提交预约',
  'reservation.cancel': '取消预约',
  'reservation.ready': '预约到书',
  'reservation.expire': '预约过期',
  'announcement.create': '发布公告',
  'announcement.update': '编辑公告',
  'announcement.delete': '删除公告',
  'settings.update': '更新设置',
};

export function auditActionLabel(action) {
  return ACTION_LABELS[action] || action || '系统操作';
}

export function greetingForNow(date = new Date()) {
  const hour = date.getHours();
  if (hour < 6) return '夜深了';
  if (hour < 11) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function todayCN(date = new Date()) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(date);
}

export function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage may be disabled in private mode
  }
}

export function storageRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function pct(part, total) {
  if (!total) return 0;
  return Math.round((Number(part) / Number(total)) * 100);
}
