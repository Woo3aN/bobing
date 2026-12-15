# 博饼房间服务

Cloudflare Worker 处理页面和 WebSocket，Durable Object 按房间号保存记录。每次写入仍持久化完整记录，增量优化只影响网络推送。参见 [运行成本与容量](../docs/operations.md)。

## 架构

```
woo3an.top/            博客（另一个 Worker rhinelab-blog，仓库 Woo3aN/rhinelab-blog-theme，
                       本 Worker 不处理根路径）
woo3an.top/bobing/     游戏本体（public/index.html）
woo3an.top/ws?...      Worker → 每个房间号一个 Durable Object
                       · WebSocket 常驻推送（无轮询）
                       · 房间记录 {code, host, started, closed, roster, events} 存 DO SQLite
                       · Hibernation API：空闲不计时长
```

## 部署边界（2026-10-02 拆分）

`woo3an.top` 一个域名两个 Worker，按路径分工，**各自独立仓库、独立部署**：

| Worker 名 | 路由 | 仓库 | 内容 |
|---|---|---|---|
| `rhinelab-blog` | `woo3an.top/*` | Woo3aN/rhinelab-blog-theme（`cf-deploy/`） | 博客 + `/lab/` |
| `bobing-game` | `woo3an.top/bobing*`、`woo3an.top/ws*` | Woo3aN/bobing（`cf/`） | 博饼游戏 + 房间服务 |

⚠️ 两个仓库的 Worker **名字必须不同**——名字就是部署单元 ID，
同名部署 = 后部署的把先部署的整个覆盖掉（2026-10-02 之前两边都叫
`bobing`，游戏一上线就把博客盖没了）。

⚠️ **route pattern 必须带 `*`**：pattern 匹配的是完整 URL，写死 `woo3an.top/ws`
只匹配不带 query 的 `/ws`；游戏连的是 `/ws?code=1234&op=...`，不带 `*` 就会漏回
博客的 `woo3an.top/*`、拿到博客的 404 页，还会被边缘缓存住（握手一直 404）。

改路由请改仓库里的 `wrangler.jsonc`，别只改 Cloudflare 控制台（下次部署会被冲掉）。

两边都是推到 `main` 自动部署（本仓库 `.github/workflows/deploy.yml`，博客那边
`.github/workflows/deploy.yml`），用的都是同名仓库密钥 `CLOUDFLARE_API_TOKEN`。

## 开发与部署

以下命令在 `cf/` 中执行。使用 Node.js 24。先构建共享判奖模块，再运行 Worker。

```bash
npm ci
npm run build
npm test
npx wrangler@4 deploy --dry-run
```

- `npm start` 启动模拟房间服务。浏览器测试请使用 [本地入口](http://127.0.0.1:8911/?ws=ws%3A%2F%2F127.0.0.1%3A8911%2Fws)。
- `npx wrangler@4 dev --port 8788` 启动本地 Worker。使用 `?ws=ws://127.0.0.1:8788/ws` 指向该服务。
- `npm test` 自动启动独立模拟房间，断线阈值缩为 2 秒。`test-auto.mjs` 和 `test-turn.mjs` 直接测试 Worker 和回合逻辑，`test-room.js` 覆盖旧协议。
- 正式环境由 [部署流程](../.github/workflows/deploy.yml) 构建发布。Worker 使用模块导入，部署必须启用打包。自建时请修改 `wrangler.jsonc`、流程中的账号 ID 和 `../src/network.js` 的 `NET_WS_URL`。

## WebSocket 协议

建房或加入使用 `/ws?v=2&code=1234&op=create|join&name=昵称&pid=客户端标识`。房间协议由创建者确定，以首帧的 `r.v` 为准。无版本号的旧房间保留客户端掷骰。旧版加入 v2 房间会收到 HTTP 409，请更新页面。

| 消息 | 行为 |
| --- | --- |
| `start` | 房主传入 `quotas`，五级普通奖项分别取 0–99 的整数，缺省使用默认值。 |
| `roll` / `skip` | 传 `s`（座次）、`gen`（局号）、`turn`（已有事件数）。均从 0 开始。代博带 `a:1`。服务器检查座次、权限和回合，自行生成点数。 |
| `room` | 首次连接、重连、房间状态变化或收到 `sync` 时返回完整房间记录。 |
| `delta` | 正常掷骰或跳过仅发送 `from`、单条 `event` 和不含历史的 `r`。客户端检查局号及序号，不连续时请求 `sync`。 |
| `reset` | 房主清空事件并递增局号，返回大厅。旧局的掷骰和跳过请求失效。 |

服务器维护 `current`、`phase`、`pool` 和收官剩余次数，客户端回放已确认事件并计算个人奖项。观战者只读。房间号与客户端标识适合熟人娱乐，未提供账户级身份验证。

## 掉线 / 挂机托管（自动处置，无需人管）

| 情况 | 处理 |
|---|---|
| 轮到某人 15 秒没动静（页面开着也算） | 判定托管，自动替他博 |
| 直接掉线（关窗口等） | 等 5 秒开始替他博 |
| 托管中 | 每 0.4 秒一把，最多 5 把（满 5 后每轮 0.2 秒跳过） |
| 从**第一次代博**起 2 分钟内回来 | 一切照常（本人可点主按钮取消托管） |
| 超过 2 分钟 | 彻底断线：只点名一次、静默跳过、重连只读观战、连本人也不能取消 |
| 所有座位都进入托管 | 状态标记为跳过阶段（停止追加跳过事件），各端显示"本局已停止" |
| 所有人都被移出 | 房间自动解散（DO alarm 兜底） |
