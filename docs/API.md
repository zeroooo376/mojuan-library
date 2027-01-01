# 墨卷图书馆 · API 说明

所有接口位于 `/api` 下，请求与响应（CSV 导出除外）均为 JSON。认证使用 **HttpOnly 会话 Cookie**（`mj_session`，`SameSite=Lax`，默认有效期 7 天），不需要手动传递 Token。

## 响应约定

成功响应为 `200 OK`，主体是业务数据对象，例如：

```json
{
  "items": [],
  "pagination": { "page": 1, "pageSize": 8, "total": 54, "totalPages": 7 }
}
```

错误响应使用对应 HTTP 状态码，主体统一为：

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "当前暂无可借复本，可预约后排队"
  }
}
```

常见状态码：`400` 参数错误、`401` 未登录/会话失效、`403` 权限不足或来源校验失败、`404` 资源不存在、`409` 业务冲突、`413` 请求过大、`422` 字段校验失败、`429` 登录尝试过于频繁、`500` 服务器内部错误。

## 认证与账号

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/health` | 公开 | 健康检查，返回版本与时间 |
| GET | `/api/public/settings` | 公开 | 公开设置、分类列表、版本与演示模式 |
| GET | `/api/public/overview` | 公开 | 馆藏品种/册数、分类数、读者数、当前在借数 |
| POST | `/api/auth/login` | 公开 | 用户名或邮箱 + 密码登录；成功后写入会话 Cookie |
| POST | `/api/auth/register` | 公开 | 读者自助注册（受 `allowRegistration` 控制） |
| POST | `/api/auth/logout` | 可选登录 | 删除当前会话并清除 Cookie |
| GET | `/api/auth/me` | 登录 | 当前用户资料（含读者证号、借阅统计等） |
| PUT | `/api/profile` | 登录 | 修改自己的姓名、邮箱、电话 |
| POST | `/api/profile/password` | 登录 | 校验当前密码后修改密码；其他会话全部失效 |

登录示例：

```bash
curl -i -c cookies.txt -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"Admin@123"}' \
  http://localhost:3000/api/auth/login
```

## 图书、收藏与导入导出

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/books` | 登录 | 列表；参数 `q` `category` `availability=all\|available\|reserved\|out` `sort=newest\|popular\|available\|title` `page` `pageSize` |
| GET | `/api/books/:id` | 登录 | 单本详情，含当前读者收藏与预约状态 |
| POST | `/api/books` | 管理员/馆员 | 新增图书 |
| PUT | `/api/books/:id` | 管理员/馆员 | 更新图书（可只传需要修改的字段） |
| DELETE | `/api/books/:id` | 管理员/馆员 | 软下架；有在借或有效预约时返回 409 |
| GET | `/api/favorites` | 读者 | 我的收藏列表，支持与图书列表相同的筛选/分页参数（`pageSize` 上限按图书接口） |
| POST | `/api/books/:id/favorite` | 读者 | 加入书架（幂等） |
| DELETE | `/api/books/:id/favorite` | 读者 | 移出书架（幂等） |
| POST | `/api/books/import` | 管理员/馆员 | JSON `{ "csv": "..." }` 批量导入，返回 `{total, imported, skipped, errors[], errorsTruncated}` |
| GET | `/api/books/import-template` | 管理员/馆员 | 下载 CSV 模板 |
| GET | `/api/export/books.csv` | 管理员/馆员 | 导出馆藏目录（UTF-8 BOM） |

新增/编辑图书请求体字段（`PUT` 可省略未修改字段）：

```json
{
  "title": "示例书名",
  "author": "示例作者",
  "isbn": "9787001234567",
  "category": "文学",
  "publisher": "示例出版社",
  "publishYear": 2026,
  "priceCents": 4200,
  "callNumber": "I247.5/01",
  "location": "二楼·文学阅览区",
  "totalCopies": 3,
  "description": "内容简介",
  "coverStyle": 0
}
```

- `isbn` 必须通过 ISBN-10 / ISBN-13 校验；同一本未下架图书的 ISBN 唯一；
- `category` 必须是系统分类之一（见 `/api/public/settings` 的 `categories`）；
- `priceCents` 为整数分；`coverStyle` 为 0–5；
- `totalCopies` 不能小于当前在借复本数与已到书预约保留数之和。

## 借阅流通、罚金与预约

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/loans` | 登录 | 管理员/馆员查看全部；读者只看自己。参数 `status=all\|borrowed\|due_soon\|overdue\|returned` `q` `page` `pageSize`；返回 `counts` 与 `unpaidFinesCents` |
| POST | `/api/loans` | 登录 | 读者传 `{bookId}` 借给自己；管理员/馆员传 `{userId, bookId}` 代读者办理 |
| POST | `/api/loans/:id/return` | 本人或管理员/馆员 | 归还；逾期会自动计算罚金并置为待缴 |
| POST | `/api/loans/:id/renew` | 本人或管理员/馆员 | 续借，受最大次数、逾期、罚金、排队预约等条件约束 |
| POST | `/api/loans/:id/fine` | 管理员/馆员 | JSON `{ "action": "pay" \| "waive" }` 确认收取或免除待缴罚金 |
| GET | `/api/reservations` | 登录 | 管理员/馆员查看全部，读者只看自己；参数 `scope=active\|history\|all` `q` `page` `pageSize`；返回 `counts` |
| POST | `/api/reservations` | 读者 | JSON `{ "bookId": 1 }`；仅在无可借复本时允许 |
| POST | `/api/reservations/:id/cancel` | 本人或管理员/馆员 | 取消进行中的预约；取消已到书预约会释放保留并顺延 |
| GET | `/api/export/loans.csv` | 管理员/馆员 | 导出借阅记录（UTF-8 BOM） |

### 借阅与续借约束

借阅会校验：账号启用、读者角色、当前无逾期图书、无未缴罚金、未达到 `maxBorrow`、未重复借同一本在借图书、存在可借复本或本人已到书预约复本。

续借会校验：借阅未归还、未逾期、`renewedCount < maxRenews`、名下无其他逾期图书、无未缴罚金、该书无等待中的预约。新的应还日期在原 `dueDate` 上增加 `renewDays`。

### 预约规则

- 只在“在架可借复本 − 已到书保留复本 = 0”时允许预约；
- 同一读者对同一本书不能重复预约，正在借阅同一本时也不能预约；
- 归还图书、增加馆藏复本或取消已到书预约时，空出的复本会立即按排队顺序转为下一位读者的「已到书」保留；
- 已到书保留到期后，在任意已登录 API 请求开始时自动清理并顺延，同时向相关读者发送站内消息。

## 用户管理（仅管理员，除用户列表外）

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/users` | 管理员/馆员 | 管理员可按 `role` `status` `q` 筛选；馆员调用时强制仅返回读者 |
| POST | `/api/users` | 管理员 | 新增用户：`{name, username, email, phone, role, password}` |
| PUT | `/api/users/:id` | 管理员 | 编辑姓名、邮箱、电话、角色；不能修改自己的角色；最后一个管理员不能被降级 |
| POST | `/api/users/:id/status` | 管理员 | JSON `{ "status": "active" \| "disabled" }`；停用会立即删除该用户全部会话 |
| POST | `/api/users/:id/reset-password` | 管理员 | JSON `{ "newPassword": "..." }`；不能通过该接口重置自己的密码 |
| GET | `/api/export/readers.csv` | 管理员 | 导出用户清单（UTF-8 BOM） |

## 公告、通知、报表与日志

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/announcements` | 登录 | 公告列表，置顶优先；置顶项按创建时间倒序 |
| POST | `/api/announcements` | 管理员/馆员 | JSON `{title, content, pinned}` |
| PUT | `/api/announcements/:id` | 管理员/馆员 | 编辑公告（可只传修改字段） |
| DELETE | `/api/announcements/:id` | 管理员/馆员 | 删除公告 |
| GET | `/api/notifications` | 登录 | 最近 30 条消息与未读数 |
| POST | `/api/notifications/:id/read` | 消息拥有者 | 标记单条已读；非本人消息返回 404 |
| POST | `/api/notifications/read-all` | 登录 | 全部标为已读 |
| GET | `/api/stats/overview?months=3\|6\|12` | 管理员/馆员 | 工作台/报表数据：概览、趋势、分类、热门图书、读者榜、需关注借阅、最近动态 |
| GET | `/api/reader/overview` | 读者 | 读者首页数据：个人统计、在借列表、推荐、公告与分类 |
| GET | `/api/audit-logs` | 管理员 | 参数 `entity` `q` `page` `pageSize`；按时间倒序 |

## 系统设置

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/settings` | 管理员 | 完整设置、分类与运行环境信息 |
| PUT | `/api/settings` | 管理员 | 可只传部分字段；校验后立即生效 |

设置字段：`libraryName`、`subtitle`、`contactEmail`、`contactPhone`、`loanDays`（1–365）、`maxBorrow`（1–50）、`renewDays`（1–180）、`maxRenews`（0–5）、`finePerDayCents`（0–10000 的整数分）、`reservationHoldDays`（1–30）、`allowRegistration`（布尔）。

## 安全说明

- 密码使用随机盐 + scrypt 哈希存储，从不以任何接口返回；
- 会话 Token 仅保存在 HttpOnly Cookie 中，数据库只保存其 SHA-256 摘要；
- 除 `GET/HEAD` 外的 API 请求若带有 `Origin` 或 `Sec-Fetch-Site: cross-site`，会进行同源校验；
- 登录按 IP 计数，10 次失败后封禁 10 分钟（内存计数，进程重启后清空）；
- 静态服务与所有响应附带 CSP、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy` 等安全响应头；
- 数据库查询均使用预编译参数绑定；LIKE 搜索转义 `%`、`_` 与反斜杠。
