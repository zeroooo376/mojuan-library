import { AppError } from './errors.mjs';

export const DEFAULT_SETTINGS = {
  libraryName: '墨卷图书馆',
  subtitle: '校园阅读与知识共享中心',
  contactEmail: 'library@mojuan.example',
  contactPhone: '000-0000 0000',
  loanDays: '30',
  maxBorrow: '5',
  renewDays: '15',
  maxRenews: '1',
  finePerDayCents: '50',
  reservationHoldDays: '3',
  allowRegistration: '1',
  demoMode: '1',
};

const INTEGER_RULES = {
  loanDays: [1, 365],
  maxBorrow: [1, 50],
  renewDays: [1, 180],
  maxRenews: [0, 5],
  finePerDayCents: [0, 10000],
  reservationHoldDays: [1, 30],
};

const STRING_RULES = {
  libraryName: [2, 40, '图书馆名称'],
  subtitle: [0, 80, '副标题'],
  contactEmail: [0, 120, '联系邮箱'],
  contactPhone: [0, 40, '联系电话'],
};

function intValue(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const raw = { ...DEFAULT_SETTINGS };
  for (const row of rows) raw[row.key] = row.value;
  return {
    libraryName: raw.libraryName,
    subtitle: raw.subtitle,
    contactEmail: raw.contactEmail,
    contactPhone: raw.contactPhone,
    loanDays: intValue(raw.loanDays, 30),
    maxBorrow: intValue(raw.maxBorrow, 5),
    renewDays: intValue(raw.renewDays, 15),
    maxRenews: intValue(raw.maxRenews, 1),
    finePerDayCents: intValue(raw.finePerDayCents, 50),
    reservationHoldDays: intValue(raw.reservationHoldDays, 3),
    allowRegistration: raw.allowRegistration === '1',
    demoMode: raw.demoMode === '1',
  };
}

export function publicSettings(settings, extra = {}) {
  return {
    libraryName: settings.libraryName,
    subtitle: settings.subtitle,
    contactEmail: settings.contactEmail,
    contactPhone: settings.contactPhone,
    loanDays: settings.loanDays,
    maxBorrow: settings.maxBorrow,
    renewDays: settings.renewDays,
    maxRenews: settings.maxRenews,
    finePerDayCents: settings.finePerDayCents,
    reservationHoldDays: settings.reservationHoldDays,
    allowRegistration: settings.allowRegistration,
    demoMode: settings.demoMode,
    ...extra,
  };
}

export function writeDefaultSettings(db, { demoMode = true } = {}) {
  const insert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING',
  );
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insert.run(key, key === 'demoMode' ? (demoMode ? '1' : '0') : value);
  }
}

export function updateSettings(db, current, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new AppError(422, '设置内容格式不正确', 'VALIDATION_ERROR');
  }
  const next = { ...current };
  for (const [key, [min, max, label]] of Object.entries(STRING_RULES)) {
    if (patch[key] !== undefined) {
      if (typeof patch[key] !== 'string') throw new AppError(422, `${label}格式不正确`);
      const trimmed = patch[key].trim();
      if (trimmed.length < min || trimmed.length > max) {
        throw new AppError(422, `${label}长度需为 ${min}–${max} 个字符`);
      }
      next[key] = trimmed;
    }
  }
  if (next.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.contactEmail)) {
    throw new AppError(422, '联系邮箱格式不正确');
  }
  for (const [key, [min, max]] of Object.entries(INTEGER_RULES)) {
    if (patch[key] !== undefined) {
      if (!Number.isInteger(patch[key])) throw new AppError(422, `${key} 必须为整数`);
      if (patch[key] < min || patch[key] > max) {
        throw new AppError(422, `${key} 需在 ${min}–${max} 之间`);
      }
      next[key] = patch[key];
    }
  }
  if (patch.allowRegistration !== undefined) {
    if (typeof patch.allowRegistration !== 'boolean') {
      throw new AppError(422, '开放注册设置格式不正确');
    }
    next.allowRegistration = patch.allowRegistration;
  }

  if (next.allowRegistration && next.maxBorrow < 1) {
    throw new AppError(422, '最大借阅数量至少为 1');
  }

  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  for (const key of Object.keys(INTEGER_RULES)) upsert.run(key, String(next[key]));
  for (const key of Object.keys(STRING_RULES)) upsert.run(key, String(next[key]));
  upsert.run('allowRegistration', next.allowRegistration ? '1' : '0');
  return next;
}
