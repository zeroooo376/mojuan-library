import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, TestClient } from './helpers.mjs';
import { addDays } from '../src/time.mjs';

let srv;
let admin;
let adminUser;
let seq = 0;
const TODAY = '2027-01-01';

before(async () => {
  srv = await startServer();
  admin = await srv.loginAs('admin', 'Admin@123');
  adminUser = (await admin.get('/api/auth/me')).data.user;
});

after(async () => {
  await srv.close();
});

async function createUser(role = 'reader', overrides = {}) {
  seq += 1;
  const username = overrides.username || `autotest${seq}`;
  const password = overrides.password || 'Test@12345';
  const response = await admin.post('/api/users', {
    name: overrides.name || `自动测试用户${seq}`,
    username,
    email: overrides.email || `${username}@example.com`,
    phone: overrides.phone || '13900000000',
    role,
    password,
  });
  assert.equal(response.status, 200, `create user: ${JSON.stringify(response.data)}`);
  return response.data.user;
}

async function availableBook() {
  const response = await admin.get('/api/books?availability=available&pageSize=1&sort=available');
  assert.equal(response.status, 200);
  assert.ok(response.data.items.length > 0);
  return response.data.items[0];
}

test('admin user lifecycle: create, update, disable, reset and self-protection', async () => {
  const librarian = await createUser('librarian');
  assert.equal(librarian.role, 'librarian');
  assert.equal(librarian.cardNumber, null);
  const libClient = await srv.loginAs(librarian.username, 'Test@12345');
  assert.equal((await libClient.get('/api/auth/me')).data.user.role, 'librarian');

  const member = await createUser('reader');
  assert.match(member.cardNumber, /^R2027\d{4}$/);
  const memberClient = await srv.loginAs(member.username, 'Test@12345');
  assert.equal((await memberClient.get('/api/auth/me')).data.user.role, 'reader');

  const duplicate = await admin.post('/api/users', {
    name: '重复用户',
    username: member.username,
    email: 'another@example.com',
    role: 'reader',
    password: 'Test@12345',
  });
  assert.equal(duplicate.status, 409);
  const badRole = await admin.post('/api/users', {
    name: '错误角色',
    username: 'badroleuser',
    email: 'badrole@example.com',
    role: 'superuser',
    password: 'Test@12345',
  });
  assert.equal(badRole.status, 422);
  const weakPassword = await admin.post('/api/users', {
    name: '弱密码用户',
    username: 'weakuser',
    email: 'weak@example.com',
    role: 'reader',
    password: '12345678',
  });
  assert.equal(weakPassword.status, 422);

  const updated = await admin.put(`/api/users/${member.id}`, {
    name: '更新后的读者',
    email: 'member.updated@example.com',
    phone: '13900001234',
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.name, '更新后的读者');
  assert.equal(updated.data.user.email, 'member.updated@example.com');
  const duplicateEmail = await admin.put(`/api/users/${member.id}`, { email: adminUser.email });
  assert.equal(duplicateEmail.status, 409);

  // A reader with an active loan cannot be converted into staff.
  const book = await availableBook();
  const loan = await admin.post('/api/loans', { userId: member.id, bookId: book.id });
  assert.equal(loan.status, 200);
  const blockedRole = await admin.put(`/api/users/${member.id}`, { role: 'librarian' });
  assert.equal(blockedRole.status, 409);
  assert.match(blockedRole.data.error.message, /未归还/);
  await admin.post(`/api/loans/${loan.data.loan.id}/return`, {});
  const promoted = await admin.put(`/api/users/${member.id}`, { role: 'librarian' });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.data.user.role, 'librarian');
  assert.equal(promoted.data.user.cardNumber, null);

  // Disabling revokes existing sessions and blocks login.
  const disabled = await admin.post(`/api/users/${member.id}/status`, { status: 'disabled' });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.data.user.status, 'disabled');
  assert.equal((await memberClient.get('/api/auth/me')).status, 401);
  assert.equal((await memberClient.post('/api/auth/login', { username: member.username, password: 'Test@12345' })).status, 403);
  const enabled = await admin.post(`/api/users/${member.id}/status`, { status: 'active' });
  assert.equal(enabled.status, 200);
  const memberAgain = await srv.loginAs(member.username, 'Test@12345');
  assert.equal((await memberAgain.get('/api/auth/me')).status, 200);

  // Password reset invalidates old sessions and old credentials.
  const resetOldClient = await srv.loginAs(member.username, 'Test@12345');
  const reset = await admin.post(`/api/users/${member.id}/reset-password`, { newPassword: 'Reset@12345' });
  assert.equal(reset.status, 200);
  assert.equal((await resetOldClient.get('/api/auth/me')).status, 401);
  assert.equal((await srv.client().post('/api/auth/login', { username: member.username, password: 'Test@12345' })).status, 401);
  const resetNewClient = await srv.loginAs(member.username, 'Reset@12345');
  assert.equal((await resetNewClient.get('/api/auth/me')).status, 200);
  const weakReset = await admin.post(`/api/users/${member.id}/reset-password`, { newPassword: 'short' });
  assert.equal(weakReset.status, 422);

  // Self-protection rules keep the current admin from locking themselves out.
  const selfDisable = await admin.post(`/api/users/${adminUser.id}/status`, { status: 'disabled' });
  assert.equal(selfDisable.status, 409);
  const selfDemote = await admin.put(`/api/users/${adminUser.id}`, { role: 'librarian' });
  assert.equal(selfDemote.status, 409);
  const selfReset = await admin.post(`/api/users/${adminUser.id}/reset-password`, { newPassword: 'Whatever@123' });
  assert.equal(selfReset.status, 409);

  const users = await admin.get('/api/users?role=reader&pageSize=50');
  assert.equal(users.status, 200);
  assert.equal(users.data.items.every((user) => user.role === 'reader'), true);
  assert.equal(users.data.items.some((user) => user.name === '更新后的读者'), false);
});

test('profile update and password change protect other sessions', async () => {
  const user = await createUser('reader');
  const sessionA = await srv.loginAs(user.username, 'Test@12345');
  const sessionB = await srv.loginAs(user.username, 'Test@12345');

  const updated = await sessionA.put('/api/profile', {
    name: '个人资料更新',
    email: 'profile.updated@example.com',
    phone: '13700001234',
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.name, '个人资料更新');
  assert.equal(updated.data.user.email, 'profile.updated@example.com');
  assert.equal((await sessionA.get('/api/auth/me')).data.user.name, '个人资料更新');

  const conflict = await sessionA.put('/api/profile', { email: adminUser.email });
  assert.equal(conflict.status, 409);
  const invalidPhone = await sessionA.put('/api/profile', { phone: 'abc' });
  assert.equal(invalidPhone.status, 422);

  const wrongCurrent = await sessionA.post('/api/profile/password', {
    currentPassword: 'NotMyPassword1',
    newPassword: 'Brandnew@456',
  });
  assert.equal(wrongCurrent.status, 422);
  const samePassword = await sessionA.post('/api/profile/password', {
    currentPassword: 'Test@12345',
    newPassword: 'Test@12345',
  });
  assert.equal(samePassword.status, 422);

  const changed = await sessionA.post('/api/profile/password', {
    currentPassword: 'Test@12345',
    newPassword: 'Brandnew@456',
  });
  assert.equal(changed.status, 200);
  assert.equal((await sessionB.get('/api/auth/me')).status, 401);
  assert.equal((await sessionA.get('/api/auth/me')).status, 200);
  assert.equal((await srv.client().post('/api/auth/login', { username: user.username, password: 'Test@12345' })).status, 401);
  const newLogin = await srv.loginAs(user.username, 'Brandnew@456');
  assert.equal((await newLogin.get('/api/auth/me')).status, 200);
});

test('settings validation, persistence and immediate effect on new loans', async () => {
  const initial = await admin.get('/api/settings');
  assert.equal(initial.status, 200);
  assert.equal(initial.data.libraryName, '墨卷图书馆');
  assert.equal(initial.data.system.version, '1.0.0');
  assert.equal(initial.data.system.storage.includes('SQLite'), true);

  const badDays = await admin.put('/api/settings', { loanDays: 0 });
  assert.equal(badDays.status, 422);
  const badName = await admin.put('/api/settings', { libraryName: 'X' });
  assert.equal(badName.status, 422);
  const badEmail = await admin.put('/api/settings', { contactEmail: 'not-an-email' });
  assert.equal(badEmail.status, 422);
  const badFine = await admin.put('/api/settings', { finePerDayCents: -1 });
  assert.equal(badFine.status, 422);

  const changed = await admin.put('/api/settings', {
    libraryName: '测试图书馆',
    subtitle: '自动化测试中的图书馆',
    loanDays: 45,
    finePerDayCents: 100,
    allowRegistration: false,
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.settings.libraryName, '测试图书馆');
  assert.equal(changed.data.settings.loanDays, 45);
  assert.equal(changed.data.settings.finePerDayCents, 100);
  assert.equal(changed.data.settings.allowRegistration, false);
  const pub = await srv.client().get('/api/public/settings');
  assert.equal(pub.data.libraryName, '测试图书馆');
  assert.equal(pub.data.loanDays, 45);
  assert.equal(pub.data.finePerDayCents, 100);
  assert.equal(pub.data.allowRegistration, false);

  const reader = await createUser('reader');
  const book = await availableBook();
  const loan = await admin.post('/api/loans', { userId: reader.id, bookId: book.id });
  assert.equal(loan.status, 200);
  assert.equal(loan.data.loan.dueDate, addDays(TODAY, 45));
  await admin.post(`/api/loans/${loan.data.loan.id}/return`, {});

  const restored = await admin.put('/api/settings', {
    libraryName: '墨卷图书馆',
    subtitle: '校园阅读与知识共享中心',
    loanDays: 30,
    finePerDayCents: 50,
    allowRegistration: true,
  });
  assert.equal(restored.status, 200);
  assert.equal(restored.data.settings.libraryName, '墨卷图书馆');
  assert.equal(restored.data.settings.allowRegistration, true);
});

test('announcements honor pinned ordering and staff permissions', async () => {
  const librarian = await srv.loginAs('librarian', 'Lib@12345');
  const reader = await srv.loginAs('reader01', 'Reader@123');

  const created = await librarian.post('/api/announcements', {
    title: '馆员发布的测试公告',
    content: '这是一条用于验证公告发布、置顶与权限控制的测试公告。',
    pinned: true,
  });
  assert.equal(created.status, 200);
  const announcement = created.data.announcement;
  assert.equal(announcement.pinned, true);
  assert.equal(announcement.authorName, '许静姝');

  const list = await reader.get('/api/announcements');
  assert.equal(list.status, 200);
  assert.equal(list.data.items[0].id, announcement.id);
  assert.equal(list.data.items[0].pinned, true);

  const forbidden = await reader.post('/api/announcements', {
    title: '读者不能发布',
    content: '不应创建成功',
    pinned: false,
  });
  assert.equal(forbidden.status, 403);
  const invalid = await librarian.post('/api/announcements', { title: '短', content: '', pinned: false });
  assert.equal(invalid.status, 422);

  const edited = await admin.put(`/api/announcements/${announcement.id}`, {
    title: '已编辑的测试公告',
    content: '公告内容已经更新。',
    pinned: false,
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.announcement.title, '已编辑的测试公告');
  assert.equal(edited.data.announcement.pinned, false);

  const removed = await librarian.delete(`/api/announcements/${announcement.id}`);
  assert.equal(removed.status, 200);
  const afterDelete = await reader.get('/api/announcements');
  assert.equal(afterDelete.data.items.some((item) => item.id === announcement.id), false);
});

test('notifications can be read individually and in bulk by their owner only', async () => {
  const owner = await srv.loginAs('reader01', 'Reader@123');
  const other = await srv.loginAs('reader02', 'Reader@123');
  const before = await owner.get('/api/notifications');
  assert.equal(before.status, 200);
  assert.ok(before.data.unreadCount >= 1);
  const unread = before.data.items.find((item) => !item.isRead);
  assert.ok(unread);

  const foreignAttempt = await other.post(`/api/notifications/${unread.id}/read`, {});
  assert.equal(foreignAttempt.status, 404);
  const marked = await owner.post(`/api/notifications/${unread.id}/read`, {});
  assert.equal(marked.status, 200);
  const afterOne = await owner.get('/api/notifications');
  assert.equal(afterOne.data.unreadCount, before.data.unreadCount - 1);
  const readAll = await owner.post('/api/notifications/read-all', {});
  assert.equal(readAll.status, 200);
  const afterAll = await owner.get('/api/notifications');
  assert.equal(afterAll.data.unreadCount, 0);
});

test('statistics overview validates ranges and reports consistent data', async () => {
  const params = await admin.get('/api/books?pageSize=1');
  const initialTitles = params.data.pagination.total;
  const overview = await admin.get('/api/stats/overview?months=6');
  assert.equal(overview.status, 200);
  assert.equal(overview.data.rangeMonths, 6);
  assert.equal(overview.data.trend.length, 6);
  assert.equal(overview.data.categories.length, 11);
  assert.equal(overview.data.topReaders.length, 5);
  assert.equal(overview.data.popularBooks.length, 6);
  assert.ok(overview.data.attentionLoans.length > 0);
  assert.ok(overview.data.stats.overdueLoans >= 2);
  assert.equal(overview.data.stats.totalTitles, initialTitles);
  assert.equal(
    overview.data.categories.reduce((sum, item) => sum + item.copies, 0),
    overview.data.stats.totalCopies,
  );
  assert.equal(
    overview.data.stats.availableCopies,
    overview.data.stats.totalCopies - overview.data.stats.activeLoans,
  );
  assert.equal(overview.data.trend.at(-1).month, '2027-01');

  const year = await admin.get('/api/stats/overview?months=12');
  assert.equal(year.status, 200);
  assert.equal(year.data.trend.length, 12);
  assert.equal(year.data.trend[0].month, '2026-02');
  const invalid = await admin.get('/api/stats/overview?months=5');
  assert.equal(invalid.status, 400);

  const reader = await srv.loginAs('reader01', 'Reader@123');
  assert.equal((await reader.get('/api/stats/overview')).status, 403);
  const readerOverview = await reader.get('/api/reader/overview');
  assert.equal(readerOverview.status, 200);
  assert.equal(readerOverview.data.currentLoans.every((loan) => loan.reader.id === readerOverview.data.currentLoans[0]?.reader.id), true);
  assert.ok(Array.isArray(readerOverview.data.recommendedBooks));
  assert.ok(readerOverview.data.announcements.length > 0);
});

test('audit logs support filters, pagination and admin-only access', async () => {
  const logs = await admin.get('/api/audit-logs?pageSize=5&page=1');
  assert.equal(logs.status, 200);
  assert.equal(logs.data.items.length, 5);
  assert.ok(logs.data.pagination.total > 10);
  assert.equal(logs.data.pagination.totalPages >= 2, true);

  const filtered = await admin.get('/api/audit-logs?entity=user&pageSize=50');
  assert.equal(filtered.status, 200);
  assert.ok(filtered.data.items.length > 0);
  assert.equal(filtered.data.items.every((item) => item.entity === 'user'), true);

  const search = await admin.get('/api/audit-logs?q=user.create&pageSize=50');
  assert.equal(search.status, 200);
  assert.ok(search.data.items.length > 0);
  assert.equal(search.data.items.every((item) => item.action === 'user.create'), true);

  const librarian = await srv.loginAs('librarian', 'Lib@12345');
  assert.equal((await librarian.get('/api/audit-logs')).status, 403);
});

test('reader export lists accounts with live borrowing status', async () => {
  const response = await admin.get('/api/export/readers.csv');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/csv/);
  const raw = await admin.raw('/api/export/readers.csv');
  assert.equal(raw.buffer.subarray(0, 3).toString('hex'), 'efbbbf');
  assert.equal(raw.buffer.toString('utf8').startsWith('\uFEFF姓名,用户名,邮箱,电话,角色,读者证号,状态,当前在借,逾期数量,待缴罚金（元）,注册时间'), true);
  assert.match(response.text, /林知夏/);
  assert.match(response.text, /reader01@mojuan\.example/);
  assert.match(response.text, /个人资料更新/);
});
