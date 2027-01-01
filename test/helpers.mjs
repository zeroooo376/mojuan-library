import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.mjs';
import { makeClock } from '../src/time.mjs';

export const BASE_NOW = '2027-01-01T06:00:00.000Z';

export class TestClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
  }

  async request(urlPath, { method = 'GET', body, headers = {} } = {}) {
    const requestHeaders = { ...headers };
    let payload;
    if (body !== undefined) {
      requestHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    if (this.cookie) requestHeaders.Cookie = this.cookie;
    const response = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers: requestHeaders,
      body: payload,
      redirect: 'manual',
    });
    const setCookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [];
    for (const line of setCookies) {
      const first = line.split(';')[0];
      if (first.startsWith('mj_session=')) {
        const value = first.slice('mj_session='.length);
        this.cookie = value ? first : '';
      }
    }
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: response.status, data, headers: response.headers, text, setCookies };
  }

  get(urlPath) {
    return this.request(urlPath);
  }

  post(urlPath, body = {}) {
    return this.request(urlPath, { method: 'POST', body });
  }

  put(urlPath, body = {}) {
    return this.request(urlPath, { method: 'PUT', body });
  }

  delete(urlPath) {
    return this.request(urlPath, { method: 'DELETE' });
  }

  async raw(urlPath) {
    const headers = {};
    if (this.cookie) headers.Cookie = this.cookie;
    const response = await fetch(`${this.baseUrl}${urlPath}`, { headers });
    return {
      status: response.status,
      headers: response.headers,
      buffer: Buffer.from(await response.arrayBuffer()),
    };
  }
}

export async function startServer(options = {}) {
  const dataDir = options.dataDir || mkdtempSync(path.join(os.tmpdir(), 'mojuan-test-'));
  let current = new Date(options.now || BASE_NOW);
  const clock = makeClock(() => new Date(current.getTime()), 'Asia/Shanghai');
  const app = createApp({
    dataDir,
    seedDemo: options.seedDemo !== undefined ? options.seedDemo : true,
    admin: options.admin || {},
    clock,
    quiet: options.quiet !== undefined ? options.quiet : true,
    secureCookies: options.secureCookies || false,
    trustProxy: options.trustProxy || false,
  });
  const address = await app.listen(0, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    app,
    dataDir,
    baseUrl,
    clock,
    setNow(value) {
      current = new Date(value);
    },
    advance(ms) {
      current = new Date(current.getTime() + ms);
    },
    client() {
      return new TestClient(baseUrl);
    },
    async loginAs(username, password) {
      const client = new TestClient(baseUrl);
      const response = await client.post('/api/auth/login', { username, password });
      if (response.status !== 200) {
        throw new Error(`Login failed for ${username}: ${response.status} ${response.text}`);
      }
      return client;
    },
    async close() {
      await app.close();
      if (!options.dataDir) {
        try {
          rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        } catch {
          // Windows may briefly keep SQLite files locked; temp cleanup is best-effort.
        }
      }
    },
  };
}
