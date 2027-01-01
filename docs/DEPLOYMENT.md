# 墨卷图书馆 · 部署与运维指南

本文面向准备把项目上线或交付演示的维护者。项目不需要任何 npm 第三方包，运行时要求 **Node.js 22.13 或更高版本**（推荐 Node.js 24 LTS）。

## 1. 本地运行

```bash
node server.mjs
# 或
npm start
```

Windows 可直接双击 `start.bat`。启动后访问 `http://localhost:3000`。

运行数据（SQLite 数据库）默认位于 `data/library.db`，`data/` 目录已在 `.gitignore` 中排除。首次启动时若数据库为空，会根据 `SEED_DEMO`（默认 `true`）写入演示数据；当 `SEED_DEMO=false` 时，只初始化设置与一个管理员账号。

### 正式模式初始化示例

```bash
# macOS / Linux（bash）
SEED_DEMO=false \
ADMIN_USERNAME=admin \
ADMIN_NAME=图书馆管理员 \
ADMIN_PASSWORD='请替换为强随机密码' \
DATA_DIR=./data-prod \
node server.mjs
```

```powershell
# Windows PowerShell
$env:SEED_DEMO='false'
$env:ADMIN_USERNAME='admin'
$env:ADMIN_NAME='图书馆管理员'
$env:ADMIN_PASSWORD='请替换为强随机密码'
$env:DATA_DIR='./data-prod'
node server.mjs
```

> 已存在数据的目录不会重新初始化；更换 `SEED_DEMO` 对已有数据库无效。正式上线务必使用全新的 `DATA_DIR`。若正式模式未设置 `ADMIN_PASSWORD`，程序会退回默认密码并在控制台给出警告，请登录后立即在个人资料中修改。

## 2. 使用 Docker Compose

项目自带 `Dockerfile`（基于 `node:24-alpine`，非 root 用户运行）与 `docker-compose.yml`。

```bash
cp .env.example .env
# 编辑 .env：
#   SEED_DEMO=false
#   ADMIN_PASSWORD=...
#   COOKIE_SECURE=true   # 当通过 HTTPS 访问时
docker compose up -d --build
docker compose ps
docker compose logs -f mojuan-library
```

- 容器内数据目录为 `/app/data`，映射到命名卷 `mojuan-library-data`；
- 健康检查访问 `/api/health`；
- 修改 `.env` 后使用 `docker compose up -d` 重新创建容器使环境变量生效；
- 如需完全重建演示环境：`docker compose down -v`（会删除数据卷，请确认无需保留数据）。

> 说明：交付环境未安装 Docker，未在本地实际构建该镜像。Dockerfile 使用官方 Node 24 镜像与内置 SQLite，无需 npm 安装依赖。

## 3. Render Blueprint

项目根目录提供了 `render.yaml` 示例：

1. 把仓库推送到 GitHub；
2. 在 Render 控制台选择 **New → Blueprint**，连接该仓库；
3. Render 会读取 `render.yaml` 创建 Web Service 与持久化磁盘；
4. 创建完成后，到服务 **Environment** 页面找到自动生成的 `ADMIN_PASSWORD`，用 `ADMIN_USERNAME`（默认 `admin`）登录；
5. 首次登录后可在系统设置中修改馆名、关闭或开启注册，并可在个人资料中修改密码。

配置要点：

- 磁盘挂载点 `/var/data` 对应 `DATA_DIR=/var/data`；
- `SEED_DEMO=false`，没有演示账号与演示数据；
- `COOKIE_SECURE=true`（Render 提供 HTTPS）；
- `TRUST_PROXY=true`（信任平台的代理头）；
- 健康检查路径 `/api/health`。

> Render 的套餐名称、价格和磁盘可用范围可能随时间调整；若 `plan: starter` 不可用，请在 Blueprint 中选择当期支持持久化磁盘的套餐。若部署在无持久化磁盘的免费实例上，容器重启/重新部署会丢失 SQLite 数据。

## 4. 自建服务器 + Nginx 反向代理（示例）

推荐生产拓扑：`HTTPS 客户端 → Nginx（TLS 终止）→ Node 服务（127.0.0.1:3000）`。

systemd 服务示例（`/etc/systemd/system/mojuan-library.service`）：

```ini
[Unit]
Description=Mojuan Library
After=network.target

[Service]
Type=simple
User=mojuan
WorkingDirectory=/opt/mojuan-library
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=3000
Environment=DATA_DIR=/var/lib/mojuan-library
Environment=APP_TIMEZONE=Asia/Shanghai
Environment=SEED_DEMO=false
Environment=ADMIN_USERNAME=admin
Environment=ADMIN_NAME=图书馆管理员
Environment=ADMIN_PASSWORD=请替换为强随机密码
Environment=COOKIE_SECURE=true
Environment=TRUST_PROXY=true
ExecStart=/usr/bin/node /opt/mojuan-library/server.mjs
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now mojuan-library
sudo systemctl status mojuan-library
```

Nginx 示例：

```nginx
server {
    listen 80;
    server_name library.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name library.example.com;

    ssl_certificate     /etc/letsencrypt/live/library.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/library.example.com/privkey.pem;

    client_max_body_size 6m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
    }
}
```

注意：

- 只有 HTTPS 可用时才设置 `COOKIE_SECURE=true`，否则浏览器不会回传会话 Cookie，表现为“登录后又跳回登录页”；
- Node 服务只监听 `127.0.0.1`，由 Nginx 对外提供 443；
- `TRUST_PROXY=true` 时 Node 才会使用 `X-Forwarded-For` 中的客户端 IP，请确保反向代理可信，不让公网直接访问 3000 端口；
- 同源校验会比较 `Origin` 与 `Host` /（在 `TRUST_PROXY=true` 时）`X-Forwarded-Host`，Nginx 需正确传递 `Host` 或 `X-Forwarded-Host`。

## 5. 从旧版本升级

1. 停止服务；
2. 按要求备份 `DATA_DIR`；
3. 替换程序文件（保留数据目录与 `.env`）；
4. 重新启动，检查 `/api/health`、首页与登录；
5. 如未来版本包含数据库迁移，请先阅读对应版本的发布说明再执行。

本项目目前没有引入额外中间件、缓存或后台任务进程，升级只需替换代码并重启。

## 6. 备份与恢复

SQLite 运行在 WAL 模式。最稳妥的备份方式是**停服备份**：

```bash
# 1) 停止 Node / systemd / 容器
sudo systemctl stop mojuan-library

# 2) 备份整个数据目录（按时间戳命名）
sudo tar -czf "/var/backups/mojuan-$(date +%F-%H%M).tar.gz" -C /var/lib/mojuan-library .

# 3) 启动服务
sudo systemctl start mojuan-library
```

恢复时反向操作：停止服务 → 将备份解压回同一 `DATA_DIR` → 启动服务。

> 不建议在服务运行中只复制 `library.db` 而忽略 `library.db-wal` / `library.db-shm`，可能得到不一致的快照。如果必须热备份，请使用 SQLite 的在线备份能力（例如安装 sqlite3 CLI 后执行 `.backup`），本项目未内置在线备份后台任务。

## 7. 重置演示数据

仅用于本地/演示环境：

1. 停止服务；
2. 备份并移走 `DATA_DIR`（例如改名 `data` → `data-backup-2027...`）；
3. 确保 `SEED_DEMO=true`（或使用 compose 默认值）；
4. 重新启动，系统会生成一套全新的演示数据与演示账号。

> 此操作会清除账号、借阅、公告、日志等所有数据；生产环境请勿使用。

## 8. 常见问题排查

| 现象 | 可能原因与处理 |
| --- | --- |
| 启动时报端口被占用 | 设置 `PORT=3001` 后重启，或停止占用 3000 端口的程序 |
| `node:sqlite` 找不到或语法错误 | Node.js 版本过低；升级到 Node.js 22.13+，推荐 24 LTS |
| 登录后又回到登录页 | 在 HTTP 下设置了 `COOKIE_SECURE=true`；改用 HTTPS，或在本地测试时设为 `false` |
| 修改了 `SEED_DEMO` 但演示数据还在 | 该变量只在首次初始化空数据库时读取；需要新建数据目录或移走旧数据 |
| 保存设置后报来源校验失败 | 反向代理未传递正确的 `Host` / `X-Forwarded-Host`，或请求来自跨站页面；检查代理头 |
| 容器重建后数据消失 | 未挂载持久化卷，或执行了 `docker compose down -v`；确认数据卷挂载与备份 |
| 管理员忘记密码 | 如仍有其他管理员，可由其重置或创建新管理员；若没有，可在停服后用 SQLite 工具处理，或从备份恢复。不要直接编辑正在运行的数据库 |
| 页面样式异常或空白 | 确认使用现代浏览器且没有禁用 JavaScript/CSS；查看浏览器控制台与 `/api/health` |

## 9. 安全清单（上线前）

- 全新数据目录 + `SEED_DEMO=false`；
- 强随机 `ADMIN_PASSWORD`，并定期更换；
- 全站 HTTPS + `COOKIE_SECURE=true`；
- 反向代理后 `TRUST_PROXY=true` 且 Node 不直接对公网暴露；
- 视需要关闭读者自助注册；
- 设置防火墙、系统更新与最小运行权限；
- 制定并演练备份/恢复流程；
- 定期检查「操作日志」与「数据报表」，关注异常登录高峰、罚金处理与下架操作。
