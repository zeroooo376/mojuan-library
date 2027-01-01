import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';
import { addDays } from '../src/time.mjs';
import { isbn13FromBody } from '../src/security.mjs';

let srv;
let admin;
let userSeq = 0;
let bookSeq = 0;
const TODAY = '2027-01-01';

before(async () => {
  srv = await startServer();
  admin = await srv.loginAs('admin', 'Admin@123');
});

after(async () => {
  await srv.close();
});

async function makeReader(prefix = 'cir') {
  userSeq += 1;
  const username = `${prefix}${userSeq}`;
  const password = 'Test@12345';
  const created = await admin.post('/api/users', {
    name: `测试读者${userSeq}`,
    username,
    email: `${username}@example.com`,
    phone: '',
    role: 'reader',
    password,
  });
  assert.equal(created.status, 200, `create reader ${username}: ${JSON.stringify(created.data)}`);
  const client = await srv.loginAs(username, password);
  return { user: created.data.user, client, username };
}

async function makeBook({ title, copies = 1 } = {}) {
  bookSeq += 1;
  const isbn = isbn13FromBody(`9787${String(7000 + bookSeq).padStart(8, '0')}`);
  const created = await admin.post('/api/books', {
    title: title || `测试流通图书${bookSeq}`,
    author: '测试作者',
    isbn,
    category: '文学',
    publisher: '测试出版社',
    publishYear: 2026,
    priceCents: 3000,
    callNumber: `I247.70/${String(bookSeq).padStart(2, '0')}`,
    location: '二楼·测试阅览区',
    totalCopies: copies,
    description: '用于流通规则测试的图书。',
    coverStyle: bookSeq % 6,
  });
  assert.equal(created.status, 200, `create book: ${JSON.stringify(created.data)}`);
  return created.data.book;
}

function setDueDate(loanId, date) {
  srv.app.db.prepare('UPDATE loans SET due_date = ? WHERE id = ?').run(date, loanId);
}

test('borrow, duplicate check, ownership and return lifecycle', async () => {
  const a = await makeReader();
  const b = await makeReader();
  const book = await makeBook({ copies: 2 });

  const borrowed = await a.client.post('/api/loans', { bookId: book.id });
  assert.equal(borrowed.status, 200);
  const loan = borrowed.data.loan;
  assert.equal(loan.userId, a.user.id);
  assert.equal(loan.book.id, book.id);
  assert.equal(loan.status, 'active');
  assert.equal(loan.dueDate, addDays(TODAY, 30));
  assert.equal(loan.renewedCount, 0);
  assert.equal(loan.fineCents, 0);
  assert.equal(loan.canRenew, true);

  const bookAfter = await admin.get(`/api/books/${book.id}`);
  assert.equal(bookAfter.data.book.activeLoans, 1);
  assert.equal(bookAfter.data.book.availableCopies, 1);

  const duplicate = await a.client.post('/api/loans', { bookId: book.id });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data.error.message, /已借阅/);

  const second = await b.client.post('/api/loans', { bookId: book.id });
  assert.equal(second.status, 200);
  const secondLoanId = second.data.loan.id;

  const forbiddenReturn = await a.client.post(`/api/loans/${secondLoanId}/return`, {});
  assert.equal(forbiddenReturn.status, 403);
  const forbiddenRenew = await a.client.post(`/api/loans/${secondLoanId}/renew`, {});
  assert.equal(forbiddenRenew.status, 403);

  const returnedByB = await b.client.post(`/api/loans/${secondLoanId}/return`, {});
  assert.equal(returnedByB.status, 200);
  assert.equal(returnedByB.data.loan.status, 'returned');
  assert.equal(returnedByB.data.loan.fineStatus, 'none');

  const returnedByA = await a.client.post(`/api/loans/${loan.id}/return`, {});
  assert.equal(returnedByA.status, 200);
  assert.equal(returnedByA.data.loan.fineStatus, 'none');
  const again = await a.client.post(`/api/loans/${loan.id}/return`, {});
  assert.equal(again.status, 409);

  const restored = await admin.get(`/api/books/${book.id}`);
  assert.equal(restored.data.book.activeLoans, 0);
  assert.equal(restored.data.book.availableCopies, 2);
});

test('borrowing requires available copies, and staff can lend to a chosen reader', async () => {
  const reader = await makeReader();
  const oneCopy = await makeBook({ copies: 1 });
  const anotherReader = await makeReader();

  const borrowedByOther = await anotherReader.client.post('/api/loans', { bookId: oneCopy.id });
  assert.equal(borrowedByOther.status, 200);
  const unavailable = await reader.client.post('/api/loans', { bookId: oneCopy.id });
  assert.equal(unavailable.status, 409);
  assert.match(unavailable.data.error.message, /可借复本/);

  await anotherReader.client.post(`/api/loans/${borrowedByOther.data.loan.id}/return`, {});
  const staffLoan = await admin.post('/api/loans', { userId: reader.user.id, bookId: oneCopy.id });
  assert.equal(staffLoan.status, 200);
  assert.equal(staffLoan.data.loan.reader.id, reader.user.id);
  assert.equal(staffLoan.data.loan.dueDate, addDays(TODAY, 30));
  const staffReturn = await admin.post(`/api/loans/${staffLoan.data.loan.id}/return`, {});
  assert.equal(staffReturn.status, 200);

  const invalidReader = await admin.post('/api/loans', { userId: 1, bookId: oneCopy.id });
  assert.equal(invalidReader.status, 409);
  const missingBook = await reader.client.post('/api/loans', { bookId: 999999 });
  assert.equal(missingBook.status, 404);
});

test('renewal extends once and is blocked for overdue, reserved and unpaid accounts', async () => {
  const reader = await makeReader();
  const books = [];
  for (let i = 0; i < 4; i += 1) books.push(await makeBook({ copies: 1 }));

  const loan1 = (await reader.client.post('/api/loans', { bookId: books[0].id })).data.loan;
  const renewed = await reader.client.post(`/api/loans/${loan1.id}/renew`, {});
  assert.equal(renewed.status, 200);
  assert.equal(renewed.data.loan.dueDate, addDays(loan1.dueDate, 15));
  assert.equal(renewed.data.loan.renewedCount, 1);
  assert.equal(renewed.data.loan.canRenew, false);
  const secondRenew = await reader.client.post(`/api/loans/${loan1.id}/renew`, {});
  assert.equal(secondRenew.status, 409);
  assert.match(secondRenew.data.error.message, /续借次数/);
  await reader.client.post(`/api/loans/${loan1.id}/return`, {});

  const loan2 = (await reader.client.post('/api/loans', { bookId: books[1].id })).data.loan;
  setDueDate(loan2.id, addDays(TODAY, -1));
  const overdueRenew = await reader.client.post(`/api/loans/${loan2.id}/renew`, {});
  assert.equal(overdueRenew.status, 409);
  assert.match(overdueRenew.data.error.message, /逾期/);

  const list = await reader.client.get('/api/loans?status=overdue');
  const overdue = list.data.items.find((item) => item.id === loan2.id);
  assert.equal(overdue.status, 'overdue');
  assert.equal(overdue.overdueDays, 1);
  assert.equal(overdue.fineCents, 50);
  assert.equal(overdue.fineStatus, 'accrued');
  assert.equal(overdue.canRenew, false);

  const returned = await reader.client.post(`/api/loans/${loan2.id}/return`, {});
  assert.equal(returned.status, 200);
  assert.equal(returned.data.loan.overdueDays, 1);
  assert.equal(returned.data.loan.fineCents, 50);
  assert.equal(returned.data.loan.fineStatus, 'unpaid');

  const blockedBorrow = await reader.client.post('/api/loans', { bookId: books[2].id });
  assert.equal(blockedBorrow.status, 409);
  assert.match(blockedBorrow.data.error.message, /未缴罚金/);

  const settled = await admin.post(`/api/loans/${loan2.id}/fine`, { action: 'pay' });
  assert.equal(settled.status, 200);
  assert.equal(settled.data.loan.fineStatus, 'paid');
  const payAgain = await admin.post(`/api/loans/${loan2.id}/fine`, { action: 'pay' });
  assert.equal(payAgain.status, 409);

  const allowedBorrow = await reader.client.post('/api/loans', { bookId: books[2].id });
  assert.equal(allowedBorrow.status, 200);

  // Renewal is blocked while another reader is waiting for the title.
  const holder = await makeReader();
  const waitingReader = await makeReader();
  const held = await holder.client.post('/api/loans', { bookId: books[3].id });
  assert.equal(held.status, 200);
  const reservation = await waitingReader.client.post('/api/reservations', { bookId: books[3].id });
  assert.equal(reservation.status, 200);
  const blockedByWait = await holder.client.post(`/api/loans/${held.data.loan.id}/renew`, {});
  assert.equal(blockedByWait.status, 409);
  assert.match(blockedByWait.data.error.message, /预约/);
  await holder.client.post(`/api/loans/${held.data.loan.id}/return`, {});
  await waitingReader.client.post(`/api/reservations/${reservation.data.reservation.id}/cancel`, {});
  await reader.client.post(`/api/loans/${allowedBorrow.data.loan.id}/return`, {});
});

test('overdue loans block new borrowing until returned and fine is waived', async () => {
  const reader = await makeReader();
  const bookA = await makeBook();
  const bookB = await makeBook();
  const loan = (await reader.client.post('/api/loans', { bookId: bookA.id })).data.loan;
  setDueDate(loan.id, addDays(TODAY, -3));
  const blocked = await reader.client.post('/api/loans', { bookId: bookB.id });
  assert.equal(blocked.status, 409);
  assert.match(blocked.data.error.message, /逾期未还/);

  const returned = await reader.client.post(`/api/loans/${loan.id}/return`, {});
  assert.equal(returned.status, 200);
  assert.equal(returned.data.loan.overdueDays, 3);
  assert.equal(returned.data.loan.fineCents, 150);
  assert.equal(returned.data.loan.fineStatus, 'unpaid');

  const waived = await admin.post(`/api/loans/${loan.id}/fine`, { action: 'waive' });
  assert.equal(waived.status, 200);
  assert.equal(waived.data.loan.fineStatus, 'waived');
  const borrow = await reader.client.post('/api/loans', { bookId: bookB.id });
  assert.equal(borrow.status, 200);
});

test('maximum active loans setting is enforced and restored', async () => {
  const beforeSettings = await admin.get('/api/settings');
  const originalMax = beforeSettings.data.maxBorrow;
  const changed = await admin.put('/api/settings', { maxBorrow: 1 });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.settings.maxBorrow, 1);

  const reader = await makeReader();
  const firstBook = await makeBook();
  const secondBook = await makeBook();
  const first = await reader.client.post('/api/loans', { bookId: firstBook.id });
  assert.equal(first.status, 200);
  const second = await reader.client.post('/api/loans', { bookId: secondBook.id });
  assert.equal(second.status, 409);
  assert.match(second.data.error.message, /上限/);

  const restored = await admin.put('/api/settings', { maxBorrow: originalMax });
  assert.equal(restored.status, 200);
  await reader.client.post(`/api/loans/${first.data.loan.id}/return`, {});
});

test('reservation queue promotes the first reader and enforces ready holds', async () => {
  const first = await makeReader();
  const second = await makeReader();
  const third = await makeReader();
  const fourth = await makeReader();
  const book = await makeBook({ copies: 1 });

  const tooEarly = await second.client.post('/api/reservations', { bookId: book.id });
  assert.equal(tooEarly.status, 409);
  assert.match(tooEarly.data.error.message, /直接借阅/);

  const borrowed = await first.client.post('/api/loans', { bookId: book.id });
  assert.equal(borrowed.status, 200);

  const resSecond = await second.client.post('/api/reservations', { bookId: book.id });
  assert.equal(resSecond.status, 200);
  assert.equal(resSecond.data.reservation.status, 'waiting');
  assert.equal(resSecond.data.reservation.queuePosition, 1);
  const resThird = await third.client.post('/api/reservations', { bookId: book.id });
  assert.equal(resThird.status, 200);
  assert.equal(resThird.data.reservation.queuePosition, 2);
  const duplicate = await second.client.post('/api/reservations', { bookId: book.id });
  assert.equal(duplicate.status, 409);
  const noCopy = await fourth.client.post('/api/loans', { bookId: book.id });
  assert.equal(noCopy.status, 409);

  const returned = await first.client.post(`/api/loans/${borrowed.data.loan.id}/return`, {});
  assert.equal(returned.status, 200);

  const secondReservations = await second.client.get('/api/reservations?scope=all&pageSize=10');
  const secondEntry = secondReservations.data.items.find((item) => item.bookId === book.id);
  assert.equal(secondEntry.status, 'ready');
  assert.equal(secondEntry.queuePosition, null);
  assert.ok(secondEntry.expiresAt);

  const thirdReservations = await third.client.get('/api/reservations?scope=active&pageSize=10');
  const thirdEntry = thirdReservations.data.items.find((item) => item.bookId === book.id);
  assert.equal(thirdEntry.status, 'waiting');
  assert.equal(thirdEntry.queuePosition, 2);

  const blockedByHold = await fourth.client.post('/api/loans', { bookId: book.id });
  assert.equal(blockedByHold.status, 409);
  assert.match(blockedByHold.data.error.message, /预约保留|预约后排队/);

  const fulfilled = await second.client.post('/api/loans', { bookId: book.id });
  assert.equal(fulfilled.status, 200);
  const fulfilledList = await second.client.get('/api/reservations?scope=all&pageSize=10');
  const fulfilledEntry = fulfilledList.data.items.find((item) => item.bookId === book.id);
  assert.equal(fulfilledEntry.status, 'fulfilled');
  const stillWaiting = await third.client.get('/api/reservations?scope=active&pageSize=10');
  assert.equal(stillWaiting.data.items.find((item) => item.bookId === book.id).status, 'waiting');

  await second.client.post(`/api/loans/${fulfilled.data.loan.id}/return`, {});
  const thirdReady = await third.client.get('/api/reservations?scope=active&pageSize=10');
  const entry = thirdReady.data.items.find((item) => item.bookId === book.id);
  assert.equal(entry.status, 'ready');
  const notifications = await third.client.get('/api/notifications');
  assert.equal(notifications.data.items.some((item) => item.type === 'reservation' && item.title.includes('已到馆')), true);

  const cancelled = await third.client.post(`/api/reservations/${entry.id}/cancel`, {});
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.reservation.status, 'cancelled');
  const availableAgain = await fourth.client.post('/api/loans', { bookId: book.id });
  assert.equal(availableAgain.status, 200);
  await fourth.client.post(`/api/loans/${availableAgain.data.loan.id}/return`, {});

  const staffReserve = await admin.post('/api/reservations', { bookId: book.id });
  assert.equal(staffReserve.status, 403);
});

test('ready reservations expire and automatically promote the next reader', async () => {
  const first = await makeReader();
  const second = await makeReader();
  const third = await makeReader();
  const book = await makeBook({ copies: 1 });
  const borrowed = await first.client.post('/api/loans', { bookId: book.id });
  await second.client.post('/api/reservations', { bookId: book.id });
  await third.client.post('/api/reservations', { bookId: book.id });
  await first.client.post(`/api/loans/${borrowed.data.loan.id}/return`, {});

  const beforeExpiry = await second.client.get('/api/reservations?scope=active&pageSize=10');
  assert.equal(beforeExpiry.data.items.find((item) => item.bookId === book.id).status, 'ready');
  const expiresAt = new Date(beforeExpiry.data.items.find((item) => item.bookId === book.id).expiresAt);
  assert.ok(expiresAt.getTime() > srv.clock.now().getTime());

  srv.advance(4 * 24 * 60 * 60 * 1000);
  const secondAfter = await second.client.get('/api/reservations?scope=all&pageSize=10');
  assert.equal(secondAfter.data.items.find((item) => item.bookId === book.id).status, 'expired');
  const thirdAfter = await third.client.get('/api/reservations?scope=active&pageSize=10');
  assert.equal(thirdAfter.data.items.find((item) => item.bookId === book.id).status, 'ready');

  const oldReadyCannotBorrow = await second.client.post('/api/loans', { bookId: book.id });
  assert.equal(oldReadyCannotBorrow.status, 409);
  const thirdBorrows = await third.client.post('/api/loans', { bookId: book.id });
  assert.equal(thirdBorrows.status, 200);
});
