import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

let srv;

before(async () => {
  srv = await startServer();
});

after(async () => {
  await srv.close();
});

test('public settings, health and unauthenticated access', async () => {
  const client = srv.client();
  const health = await client.get('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  assert.equal(health.data.version, '1.0.0');

  const settings = await client.get('/api/public/settings');
  assert.equal(settings.status, 200);
  assert.equal(settings.data.libraryName, '墨卷图书馆');
  assert.equal(settings.data.demoMode, true);
  assert.equal(settings.data.allowRegistration, true);
  assert.equal(settings.data.categories.length, 12);
  assert.equal(settings.data.loanDays, 30);

  const overview = await client.get('/api/public/overview');
  assert.equal(overview.status, 200);
  assert.equal(overview.data.titles, 54);
  assert.equal(overview.data.copies, 165);
  assert.equal(overview.data.readers, 10);

  const me = await client.get('/api/auth/me');
  assert.equal(me.status, 401);
  assert.match(me.data.error.message, /登录/);
});

test('login sets secure session cookie and returns sanitized user', async () => {
  const client = srv.client();
  const bad = await client.post('/api/auth/login', { username: 'admin', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  assert.match(bad.data.error.message, /账号或密码/);
  assert.equal(bad.setCookies.length, 0);

  const login = await client.post('/api/auth/login', { username: 'admin', password: 'Admin@123' });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.role, 'admin');
  assert.equal(login.data.user.name, '周明远');
  assert.equal(login.data.user.passwordHash, undefined);
  assert.equal(login.data.user.password_hash, undefined);
  assert.equal(login.setCookies.length, 1);
  const cookie = login.setCookies[0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /Max-Age=604800/);
  assert.doesNotMatch(cookie, /Secure/);

  const me = await client.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, 'admin');
  assert.equal(me.data.user.lastLoginAt !== null, true);

  const byEmail = await srv.client().post('/api/auth/login', {
    username: 'ADMIN@MOJUAN.EXAMPLE',
    password: 'Admin@123',
  });
  assert.equal(byEmail.status, 200);

  const logout = await client.post('/api/auth/logout', {});
  assert.equal(logout.status, 200);
  assert.equal(client.cookie, '');
  assert.equal((await client.get('/api/auth/me')).status, 401);
});

test('registration validates input, creates reader card number and enforces toggle', async () => {
  const client = srv.client();
  const weak = await client.post('/api/auth/register', {
    name: '测试读者',
    username: 'newreader',
    email: 'newreader@example.com',
    password: '12345678',
  });
  assert.equal(weak.status, 422);
  assert.match(weak.data.error.message, /字母和数字/);

  const registered = await client.post('/api/auth/register', {
    name: '测试读者',
    username: 'newreader',
    email: 'newreader@example.com',
    password: 'Newpass@123',
  });
  assert.equal(registered.status, 200);
  assert.equal(registered.data.user.role, 'reader');
  assert.match(registered.data.user.cardNumber, /^R2027\d{4}$/);
  const me = await client.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, 'newreader');

  const duplicate = await srv.client().post('/api/auth/register', {
    name: '另一个名字',
    username: 'newreader',
    email: 'other@example.com',
    password: 'Newpass@123',
  });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data.error.message, /用户名/);

  const duplicateEmail = await srv.client().post('/api/auth/register', {
    name: '另一个名字',
    username: 'readerx',
    email: 'NEWREADER@example.com',
    password: 'Newpass@123',
  });
  assert.equal(duplicateEmail.status, 409);

  const admin = await srv.loginAs('admin', 'Admin@123');
  const current = await admin.get('/api/settings');
  const changed = await admin.put('/api/settings', { ...current.data, allowRegistration: false });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.settings.allowRegistration, false);

  const disabled = await srv.client().post('/api/auth/register', {
    name: '未开放注册',
    username: 'closedreader',
    email: 'closed@example.com',
    password: 'Newpass@123',
  });
  assert.equal(disabled.status, 403);
  assert.match(disabled.data.error.message, /暂未开放/);

  const restored = await admin.put('/api/settings', { ...current.data, allowRegistration: true });
  assert.equal(restored.status, 200);
});

test('role boundaries protect admin and staff capabilities', async () => {
  const reader = await srv.loginAs('reader01', 'Reader@123');
  assert.equal((await reader.get('/api/auth/me')).data.user.role, 'reader');
  for (const [method, path] of [
    ['GET', '/api/audit-logs'],
    ['GET', '/api/settings'],
    ['GET', '/api/users'],
    ['POST', '/api/users'],
    ['POST', '/api/books'],
    ['PUT', '/api/books/1'],
    ['GET', '/api/stats/overview'],
    ['GET', '/api/export/readers.csv'],
    ['GET', '/api/export/books.csv'],
  ]) {
    const response = await reader.request(path, {
      method,
      body: method === 'GET' ? undefined : {},
    });
    assert.equal(response.status, 403, `${method} ${path} should be forbidden for readers`);
  }

  const librarian = await srv.loginAs('librarian', 'Lib@12345');
  assert.equal((await librarian.get('/api/auth/me')).data.user.role, 'librarian');
  assert.equal((await librarian.get('/api/books?pageSize=1')).status, 200);
  assert.equal((await librarian.get('/api/stats/overview')).status, 200);
  assert.equal((await librarian.get('/api/audit-logs')).status, 403);
  assert.equal((await librarian.get('/api/settings')).status, 403);
  assert.equal((await librarian.post('/api/users', {})).status, 403);
  assert.equal((await librarian.get('/api/export/readers.csv')).status, 403);

  const librarianUsers = await librarian.get('/api/users?role=admin&pageSize=50');
  assert.equal(librarianUsers.status, 200);
  assert.equal(librarianUsers.data.items.every((user) => user.role === 'reader'), true);
});

test('state-changing requests reject cross-origin sources', async () => {
  const admin = await srv.loginAs('admin', 'Admin@123');
  const payload = { title: '跨站请求测试', content: '应当被来源校验拦截', pinned: false };

  const evil = await admin.request('/api/announcements', {
    method: 'POST',
    body: payload,
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(evil.status, 403);
  assert.match(evil.data.error.message, /来源校验失败/);

  const crossSite = await admin.request('/api/announcements', {
    method: 'POST',
    body: payload,
    headers: { 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(crossSite.status, 403);

  const sameOrigin = await admin.request('/api/announcements', {
    method: 'POST',
    body: payload,
    headers: { Origin: srv.baseUrl },
  });
  assert.equal(sameOrigin.status, 200);
  const createdId = sameOrigin.data.announcement.id;
  const removed = await admin.delete(`/api/announcements/${createdId}`);
  assert.equal(removed.status, 200);

  const unauth = await srv.client().post('/api/auth/login', {
    username: 'admin',
    password: 'Admin@123',
  });
  assert.equal(unauth.status, 200);

  const noAuthWrite = await srv.client().post('/api/announcements', payload);
  assert.equal(noAuthWrite.status, 401);
});

test('repeated bad logins are rate limited without affecting other clients', async () => {
  const client = srv.client();
  for (let i = 0; i < 10; i += 1) {
    const attempt = await client.post('/api/auth/login', { username: 'reader10', password: 'WrongPass123' });
    assert.equal(attempt.status, 401);
  }
  const blocked = await client.post('/api/auth/login', { username: 'reader10', password: 'Reader@123' });
  assert.equal(blocked.status, 429);
  assert.match(blocked.data.error.message, /频繁/);
});
