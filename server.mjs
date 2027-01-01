import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/app.mjs';
import { APP_VERSION } from './src/constants.mjs';
import { makeClock } from './src/time.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.dirname(__filename);

const env = process.env;
const port = Number.parseInt(env.PORT || '3000', 10);
const host = env.HOST || '0.0.0.0';
const timeZone = env.APP_TIMEZONE || 'Asia/Shanghai';
const dataDirInput = env.DATA_DIR || './data';
const dataDir = path.isAbsolute(dataDirInput) ? dataDirInput : path.resolve(ROOT, dataDirInput);
const seedDemo = env.SEED_DEMO !== 'false';
const secureCookies = env.COOKIE_SECURE === 'true';
const trustProxy = env.TRUST_PROXY === 'true';
const admin = {
  username: env.ADMIN_USERNAME || undefined,
  name: env.ADMIN_NAME || undefined,
  password: env.ADMIN_PASSWORD || undefined,
};

const clock = makeClock(() => new Date(), timeZone);
const app = createApp({
  dataDir,
  seedDemo,
  admin,
  clock,
  secureCookies,
  trustProxy,
});

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('[墨卷] PORT 必须是 1–65535 之间的整数。');
  process.exit(1);
}

try {
  await app.listen(port, host);
} catch (error) {
  if (error.code === 'EADDRINUSE') {
    console.error(`[墨卷] 端口 ${port} 已被占用，请设置 PORT 环境变量更换端口后重试。`);
  } else {
    console.error('[墨卷] 服务启动失败：', error.message);
  }
  process.exit(1);
}

const shownHost = host === '0.0.0.0' ? 'localhost' : host;
console.log('');
console.log('  墨卷图书馆管理系统  ·  Mojuan Library');
console.log(`  版本 ${APP_VERSION}  ·  Node ${process.version}  ·  SQLite`);
console.log(`  访问地址  http://${shownHost}:${port}`);
console.log(`  数据目录  ${dataDir}`);
if (seedDemo) {
  console.log('  演示模式  管理员 admin / Admin@123  ·  读者 reader01 / Reader@123');
  console.log('  上线提示  正式部署请使用全新数据目录并设置 SEED_DEMO=false');
} else {
  console.log('  运行模式  正式模式（未写入演示数据）');
  if (!env.ADMIN_PASSWORD) {
    console.warn('  安全提醒  未设置 ADMIN_PASSWORD，已使用默认管理员密码，请登录后立即修改。');
  }
}
console.log('');

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`\n[墨卷] 收到 ${signal}，正在安全关闭服务…`);
  try {
    await app.close();
  } finally {
    process.exit(0);
  }
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
