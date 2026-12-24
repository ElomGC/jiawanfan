# 糖瓷碗留言处

- [GitHub 词表](https://github.com/ElomGC/jiawanfan/edit/main/guestbook/wordlist.json)里的 `block` 会拒绝投稿，`review` 会转人工审核。含网址或长数字串的投稿也会转人工审核。通过检查的留言自动公开。词表随 GitHub Pages 部署更新，后端缓存约一分钟。
- 在 Cloudflare 控制台打开 **D1 → jiawanfan-guestbook → Console**。查询待审、通过或下架时，把下面的 `123` 换成目标留言 ID。被拒绝和待审的内容仅在 D1 可见。
- [messages.json](messages.json) 存放历史留言。新留言、签到和审核记录保存在 D1。迁移时跳过了无法访问的镜像第 2、3 页，移除了两条垃圾留言。
- 签到按北京时间计日，同一网络地址每日一次。服务使用每天变化的标识执行去重和限流，数据库不保存原始 IP。

```sql
SELECT id, name, text, time FROM messages WHERE status = 'pending' ORDER BY id DESC LIMIT 100;
UPDATE messages SET status = 'published' WHERE id = 123 AND status = 'pending';
UPDATE messages SET status = 'rejected' WHERE id = 123;
```

## 部署

GitHub Pages 继续托管页面。匿名接口使用 Cloudflare Worker、D1 和 Turnstile，配置均可在免费计划内使用。浏览器通过 Cloudflare Pages 函数访问 Worker。Pages 函数使用 Cloudflare 服务绑定转发请求，沿用 Worker 的数据库和验证配置。

1. 在 `guestbook-worker/` 运行 `npx wrangler d1 create jiawanfan-guestbook`，把返回的数据库 ID 写入 `wrangler.toml` 的 `database_id`。
2. 创建一个 Managed Turnstile widget，主机名填 `jiawanfan.cn`。运行 `npx wrangler d1 migrations apply DB --remote`。
3. 部署 Worker，使用 `npx wrangler secret put TURNSTILE_SECRET` 配置 widget 密钥，使用 `npx wrangler secret put IP_KEY` 配置随机密钥。密钥保存在 Cloudflare。
4. 在 `guestbook-proxy/` 下运行 `npx wrangler pages deploy public --project-name jiawanfan-guestbook-elomgc --branch main`，把 Pages 项目地址和 Turnstile 公开站点密钥写入 [settings.json](settings.json)。如果换项目名，同步更新 `index.html` 的 CSP 和 `composer.js` 的入口校验。
