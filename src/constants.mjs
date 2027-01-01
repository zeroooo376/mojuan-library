export const APP_VERSION = '1.0.0';

export const ROLES = ['admin', 'librarian', 'reader'];

export const ROLE_LABELS = {
  admin: '管理员',
  librarian: '馆员',
  reader: '读者',
  system: '系统',
};

export const CATEGORIES = [
  '文学',
  '历史',
  '哲学',
  '社会科学',
  '计算机',
  '自然科学',
  '艺术设计',
  '经济管理',
  '生活健康',
  '教育学习',
  '少儿读物',
  '其他',
];

export const CATEGORY_META = {
  文学: { prefix: 'I247', location: '二楼·文学阅览区 A 区' },
  历史: { prefix: 'K0', location: '三楼·人文社科区 B 区' },
  哲学: { prefix: 'B0', location: '三楼·人文社科区 C 区' },
  社会科学: { prefix: 'C91', location: '三楼·人文社科区 D 区' },
  计算机: { prefix: 'TP3', location: '四楼·科技阅览区 E 区' },
  自然科学: { prefix: 'N0', location: '四楼·科技阅览区 F 区' },
  艺术设计: { prefix: 'J0', location: '二楼·艺术阅览区 G 区' },
  经济管理: { prefix: 'F0', location: '三楼·经管阅览区 H 区' },
  生活健康: { prefix: 'TS97', location: '二楼·生活阅览区 J 区' },
  教育学习: { prefix: 'G4', location: '三楼·教育阅览区 K 区' },
  少儿读物: { prefix: 'I287', location: '一楼·少儿阅览区 L 区' },
  其他: { prefix: 'Z12', location: '五楼·综合书库 M 区' },
};

export const COVER_STYLE_COUNT = 6;

export const LOAN_PERIOD_STATUSES = ['borrowed', 'overdue', 'due_soon', 'returned'];

export const RESERVATION_ACTIVE_STATUSES = ['waiting', 'ready'];
