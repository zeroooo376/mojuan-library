import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';
import { isbn13FromBody } from '../src/security.mjs';
import { toCsv } from '../src/csv.mjs';

let srv;
let admin;
let librarian;
let reader;

const isbnFor = (n) => isbn13FromBody(`9787${String(n).padStart(8, '0')}`);
const encode = encodeURIComponent;

function bookPayload(overrides = {}) {
  return {
    title: '测试馆藏·图书馆的猫',
    author: '测试作者',
    isbn: isbnFor(5001),
    category: '文学',
    publisher: '墨卷测试出版社',
    publishYear: 2026,
    priceCents: 4250,
    callNumber: 'I247.99/QA',
    location: '二楼·文学阅览区 A 区',
    totalCopies: 3,
    description: '用于自动化测试的原创示例图书。',
    coverStyle: 2,
    ...overrides,
  };
}

before(async () => {
  srv = await startServer();
  admin = await srv.loginAs('admin', 'Admin@123');
  librarian = await srv.loginAs('librarian', 'Lib@12345');
  reader = await srv.loginAs('reader01', 'Reader@123');
});

after(async () => {
  await srv.close();
});

test('catalog supports pagination, search, filters and sorting', async () => {
  const client = await srv.loginAs('librarian', 'Lib@12345');
  const page = await client.get('/api/books?pageSize=5&page=1');
  assert.equal(page.status, 200);
  assert.equal(page.data.items.length, 5);
  assert.equal(page.data.pagination.total, 54);
  assert.equal(page.data.pagination.totalPages, 11);

  const search = await client.get(`/api/books?q=${encode('三体')}`);
  assert.equal(search.data.pagination.total, 1);
  assert.equal(search.data.items[0].title, '三体');
  assert.equal(search.data.items[0].availableCopies, 0);
  assert.equal(search.data.items[0].borrowableCopies, 0);
  assert.equal(search.data.items[0].status, 'out');

  const category = await client.get(`/api/books?category=${encode('计算机')}&pageSize=50`);
  assert.equal(category.data.pagination.total, 6);
  assert.equal(category.data.items.every((book) => book.category === '计算机'), true);

  const available = await client.get('/api/books?availability=available&pageSize=50');
  assert.equal(available.data.pagination.total, 52);
  assert.equal(available.data.items.every((book) => book.borrowableCopies > 0), true);

  const out = await client.get('/api/books?availability=out&pageSize=50');
  assert.equal(out.data.pagination.total, 2);
  assert.equal(out.data.items.every((book) => book.availableCopies === 0), true);

  const popular = await client.get('/api/books?sort=popular&pageSize=5');
  const counts = popular.data.items.map((book) => book.loanCount);
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a));

  const percentSearch = await client.get(`/api/books?q=${encode('%')}`);
  assert.equal(percentSearch.data.pagination.total, 0);

  const invalidSort = await client.get('/api/books?sort=DROP');
  assert.equal(invalidSort.status, 400);

  const readerView = await reader.get(`/api/books?q=${encode('三体')}`);
  assert.equal(readerView.data.items[0].myReservationStatus, 'waiting');
  assert.equal(readerView.data.items[0].favorited, false);
  const readyView = await reader.get(`/api/books?q=${encode('小王子')}`);
  assert.equal(readyView.data.items[0].myReservationStatus, 'ready');
  assert.equal(readyView.data.items[0].borrowableCopies, 2);
  assert.equal(readyView.data.items[0].favorited, true);
});

test('librarian can create a book and invalid or duplicate ISBNs are rejected', async () => {
  const created = await librarian.post('/api/books', bookPayload());
  assert.equal(created.status, 200);
  const book = created.data.book;
  assert.equal(book.title, '测试馆藏·图书馆的猫');
  assert.equal(book.totalCopies, 3);
  assert.equal(book.availableCopies, 3);
  assert.equal(book.isbn, isbnFor(5001));

  const duplicate = await librarian.post('/api/books', bookPayload({ isbn: '978-7-0000-5001-?' }));
  // The human-readable duplicate above is intentionally malformed; the exact duplicate follows.
  assert.equal(duplicate.status, 422);

  const exactDuplicate = await librarian.post('/api/books', bookPayload({ title: '重复 ISBN' }));
  assert.equal(exactDuplicate.status, 409);
  assert.match(exactDuplicate.data.error.message, /ISBN 已存在/);

  const badIsbn = await librarian.post('/api/books', bookPayload({ isbn: '978700050019', title: '无效 ISBN' }));
  assert.equal(badIsbn.status, 422);
  assert.match(badIsbn.data.error.message, /ISBN/);

  const badCategory = await librarian.post('/api/books', bookPayload({ isbn: isbnFor(5002), category: '不存在分类' }));
  assert.equal(badCategory.status, 422);

  const readerCreate = await reader.post('/api/books', bookPayload({ isbn: isbnFor(5003) }));
  assert.equal(readerCreate.status, 403);

  const publicView = await srv.loginAs('reader02', 'Reader@123').then((client) =>
    client.get(`/api/books?q=${encode('测试馆藏')}`),
  );
  assert.equal(publicView.data.pagination.total, 1);
});

test('favorites are idempotent and visible only to their owner', async () => {
  const created = await admin.post('/api/books', bookPayload({
    title: '收藏测试图书',
    isbn: isbnFor(5004),
  }));
  const bookId = created.data.book.id;

  const added = await reader.post(`/api/books/${bookId}/favorite`);
  assert.equal(added.status, 200);
  assert.equal(added.data.favorited, true);
  const addedAgain = await reader.post(`/api/books/${bookId}/favorite`);
  assert.equal(addedAgain.status, 200);

  const favorites = await reader.get('/api/favorites?pageSize=50');
  assert.equal(favorites.status, 200);
  assert.equal(favorites.data.items.some((book) => book.id === bookId), true);
  assert.equal(favorites.data.items.find((book) => book.id === bookId).favorited, true);

  const otherReader = await srv.loginAs('reader02', 'Reader@123');
  const otherFavorites = await otherReader.get('/api/favorites?pageSize=50');
  assert.equal(otherFavorites.data.items.some((book) => book.id === bookId), false);

  const removed = await reader.delete(`/api/books/${bookId}/favorite`);
  assert.equal(removed.status, 200);
  assert.equal(removed.data.favorited, false);
  const afterRemove = await reader.get('/api/favorites?pageSize=50');
  assert.equal(afterRemove.data.items.some((book) => book.id === bookId), false);

  const missing = await reader.post('/api/books/999999/favorite');
  assert.equal(missing.status, 404);

  const staffFavorite = await admin.post(`/api/books/${bookId}/favorite`);
  assert.equal(staffFavorite.status, 403);
});

test('updating book copies cannot remove borrowed or reserved copies', async () => {
  const search = await admin.get(`/api/books?q=${encode('三体')}`);
  const book = search.data.items[0];
  assert.equal(book.activeLoans, 3);

  const tooFew = await admin.put(`/api/books/${book.id}`, { totalCopies: 2 });
  assert.equal(tooFew.status, 409);
  assert.match(tooFew.data.error.message, /不能少于/);

  const invalidYear = await admin.put(`/api/books/${book.id}`, { publishYear: 999 });
  assert.equal(invalidYear.status, 422);

  const titleChange = await admin.put(`/api/books/${book.id}`, { title: '三体（测试版）' });
  assert.equal(titleChange.status, 200);
  assert.equal(titleChange.data.book.title, '三体（测试版）');
  assert.equal(titleChange.data.book.totalCopies, 3);
  const restore = await admin.put(`/api/books/${book.id}`, { title: '三体' });
  assert.equal(restore.status, 200);

  const reserved = await admin.get(`/api/books?q=${encode('小王子')}`);
  const reservedBook = reserved.data.items[0];
  assert.equal(reservedBook.readyHolds, 1);
  const belowReserved = await admin.put(`/api/books/${reservedBook.id}`, { totalCopies: 0 });
  assert.equal(belowReserved.status, 422);
});

test('soft delete blocks active loans and hides removed books', async () => {
  const search = await admin.get(`/api/books?q=${encode('三体')}`);
  const activeBookId = search.data.items[0].id;
  const blocked = await admin.delete(`/api/books/${activeBookId}`);
  assert.equal(blocked.status, 409);
  assert.match(blocked.data.error.message, /在借/);

  const created = await admin.post('/api/books', bookPayload({
    title: '临时下架测试',
    isbn: isbnFor(5005),
  }));
  const id = created.data.book.id;
  const removed = await admin.delete(`/api/books/${id}`);
  assert.equal(removed.status, 200);
  assert.equal((await admin.get(`/api/books/${id}`)).status, 404);
  assert.equal((await admin.delete(`/api/books/${id}`)).status, 404);

  const list = await admin.get(`/api/books?q=${encode('临时下架测试')}`);
  assert.equal(list.data.pagination.total, 0);

  // The ISBN of a soft-deleted book can be reused for a new acquisition.
  const recreated = await admin.post('/api/books', bookPayload({
    title: '重新入藏测试',
    isbn: isbnFor(5005),
  }));
  assert.equal(recreated.status, 200);
});

test('CSV import validates row by row and reports row-level errors', async () => {
  const headers = ['书名', '作者', 'ISBN', '分类', '出版社', '出版年', '索书号', '馆藏地', '复本数', '单价（元）', '简介', '封面风格'];
  const isbnA = isbnFor(6001);
  const isbnB = isbnFor(6002);
  const csv = toCsv(headers, [
    ['CSV导入测试甲', '作者甲', isbnA, '文学', '导入出版社', 2026, 'I247.60/01', '二楼·文学阅览区', 2, '45.00', '带,逗号和"引号"的简介', 1],
    ['CSV导入测试乙', '作者乙', isbnB, '计算机', '导入出版社', 2025, 'TP3.60/02', '四楼·科技阅览区', 1, '59.80', '第二本导入图书', 3],
    ['无效ISBN图书', '作者丙', '12345', '文学', '导入出版社', 2026, '', '', 1, '20.00', '', ''],
    ['重复ISBN图书', '作者丁', isbnA, '文学', '导入出版社', 2026, '', '', 1, '20.00', '', ''],
  ]);
  const imported = await admin.post('/api/books/import', { csv });
  assert.equal(imported.status, 200);
  assert.equal(imported.data.total, 4);
  assert.equal(imported.data.imported, 2);
  assert.equal(imported.data.skipped, 2);
  assert.equal(imported.data.errors.length, 2);
  assert.deepEqual(imported.data.errors.map((item) => item.row), [4, 5]);
  assert.match(imported.data.errors[0].message, /ISBN/);
  assert.match(imported.data.errors[1].message, /重复/);

  const verify = await reader.get(`/api/books?q=${encode('CSV导入测试')}`);
  assert.equal(verify.data.pagination.total, 2);
  const first = verify.data.items.find((book) => book.title === 'CSV导入测试甲');
  assert.equal(first.priceCents, 4500);
  assert.equal(first.description, '带,逗号和"引号"的简介');
  assert.equal(first.coverStyle, 1);

  const missingHeader = await admin.post('/api/books/import', { csv: '书名,作者\n只有两列,测试' });
  assert.equal(missingHeader.status, 422);
  assert.match(missingHeader.data.error.message, /缺少必要列/);

  const empty = await admin.post('/api/books/import', { csv: '' });
  assert.equal(empty.status, 422);

  const readerImport = await reader.post('/api/books/import', { csv });
  assert.equal(readerImport.status, 403);
});

test('CSV exports include BOM, headers and audit-friendly labels', async () => {
  const template = await librarian.get('/api/books/import-template');
  assert.equal(template.status, 200);
  assert.match(template.headers.get('content-type'), /text\/csv/);
  const templateRaw = await librarian.raw('/api/books/import-template');
  assert.equal(templateRaw.buffer.subarray(0, 3).toString('hex'), 'efbbbf');
  assert.equal(templateRaw.buffer.toString('utf8').startsWith('\uFEFF书名,作者,ISBN'), true);
  assert.match(template.headers.get('content-disposition'), /filename\*=UTF-8''/);

  const booksCsv = await librarian.get('/api/export/books.csv');
  assert.equal(booksCsv.status, 200);
  const booksRaw = await librarian.raw('/api/export/books.csv');
  assert.equal(booksRaw.buffer.subarray(0, 3).toString('hex'), 'efbbbf');
  assert.equal(booksRaw.buffer.toString('utf8').startsWith('\uFEFF书名,作者,ISBN'), true);
  assert.match(booksCsv.text, /测试馆藏·图书馆的猫/);
  assert.match(booksCsv.text, /可借复本/);

  const readerAttempt = await reader.get('/api/export/books.csv');
  assert.equal(readerAttempt.status, 403);
});
