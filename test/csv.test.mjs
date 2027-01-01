import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toCsv } from '../src/csv.mjs';
import {
  hashPassword,
  isbn13FromBody,
  isValidEmail,
  isValidIsbn,
  isValidUsername,
  normalizeIsbn,
  validatePassword,
  verifyPassword,
} from '../src/security.mjs';
import { addDays, diffDays, monthKeyOf, recentMonthKeys } from '../src/time.mjs';

test('CSV parser handles BOM, CRLF, quotes, commas and embedded newlines', () => {
  const input = '\uFEFF书名,简介,备注\r\n"活着","一个,关于坚持的故事","他说""好好活着"""\r\n\r\n"三体","第一行\n第二行",""\r\n';
  const rows = parseCsv(input);
  assert.deepEqual(rows, [
    ['书名', '简介', '备注'],
    ['活着', '一个,关于坚持的故事', '他说"好好活着"'],
    ['三体', '第一行\n第二行', ''],
  ]);
  assert.throws(() => parseCsv('a,b\n"未闭合,内容'), (error) => error.status === 422);
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv('a,b\n1,2\n'), [['a', 'b'], ['1', '2']]);
});

test('CSV writer escapes values and neutralizes spreadsheet formulas', () => {
  const csv = toCsv(['name', 'note'], [
    ['张三', '带,逗号'],
    ['=1+1', 'line1\nline2'],
    ['quote', 'say "hi"'],
    ['-2+3', '@cmd'],
  ]);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.match(csv, /张三,"带,逗号"\r\n/);
  assert.match(csv, /'=1\+1,"line1\nline2"\r\n/);
  assert.match(csv, /"say ""hi"""/);
  assert.match(csv, /'-2\+3,'@cmd/);
  const rows = parseCsv(csv);
  assert.equal(rows[1][1], '带,逗号');
  assert.equal(rows[2][0], "'=1+1");
  assert.equal(rows[2][1], 'line1\nline2');
  const plain = toCsv(['a'], [['=1+1']], { bom: false, protect: false });
  assert.equal(plain, 'a\r\n=1+1\r\n');
});

test('ISBN, email and username validators reject malformed input', () => {
  const valid = isbn13FromBody('978700123456');
  assert.match(valid, /^\d{13}$/);
  assert.equal(isValidIsbn(valid), true);
  assert.equal(isValidIsbn(`${valid.slice(0, 12)}${(Number(valid[12]) + 1) % 10}`), false);
  assert.equal(isValidIsbn('0306406152'), true);
  assert.equal(isValidIsbn('0306406153'), false);
  assert.equal(isValidIsbn('978-7-0012-3456-7'), false);
  assert.equal(isValidIsbn('12345'), false);
  assert.equal(normalizeIsbn('978-7 0012-3456X'), '978700123456X');
  assert.equal(isValidEmail('reader@example.com'), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidUsername('reader_01'), true);
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('中文用户名'), false);
});

test('passwords use salted scrypt hashes and enforce policy', () => {
  assert.notEqual(validatePassword('short'), null);
  assert.notEqual(validatePassword('abcdefgh'), null);
  assert.notEqual(validatePassword('12345678'), null);
  assert.equal(validatePassword('Abcdefg1'), null);
  assert.notEqual(validatePassword(`A1${'x'.repeat(72)}`), null);
  const first = hashPassword('Abcdefg1');
  const second = hashPassword('Abcdefg1');
  assert.notEqual(first, second);
  assert.equal(first.startsWith('scrypt$'), true);
  assert.equal(verifyPassword('Abcdefg1', first), true);
  assert.equal(verifyPassword('WrongPass1', first), false);
  assert.equal(verifyPassword('Abcdefg1', 'not-a-valid-hash'), false);
});

test('date helpers keep calendar dates stable around month and year boundaries', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(diffDays('2026-12-31', '2027-01-01'), 1);
  assert.equal(diffDays('2027-01-10', '2027-01-01'), -9);
  assert.deepEqual(recentMonthKeys('2027-01-01', 6), ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']);
  assert.equal(monthKeyOf(new Date('2026-12-31T18:00:00Z'), 'Asia/Shanghai'), '2027-01');
});
