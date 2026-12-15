# 中秋博饼

[![在线体验](https://img.shields.io/badge/在线体验-woo3an.top%2Fbobing-8B1A1A?style=flat-square)](https://woo3an.top/bobing/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20Durable%20Objects-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![单文件零依赖](https://img.shields.io/badge/单文件-零依赖-2E7D32?style=flat-square)](#开发)
[![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)

用六颗骰子在红碗里博一桌中秋彩头。支持单人挑战、同屏轮流博和跨设备联机。游戏页面是一个独立的 HTML 文件，可以直接打开，也可以嵌入 H5。

**[在线玩](https://woo3an.top/bobing/)** · [备用入口](https://woo3an.github.io/bobing/) · [查看单文件](index.html) · [更新日志](CHANGELOG.md) · [MIT 许可证](LICENSE)

![博饼牌桌、奖池和玩家战绩](preview-full.png)

## 开始游戏

| 模式 | 人数 | 怎么玩 |
| --- | ---: | --- |
| 单人挑战 | 1 | 选「单人」，点击「单人挑战」，看看几把能博出状元。 |
| 同屏轮流 | 2–15 | 设置名字，展开「奖项数量」可调整份数，按照屏幕提示把设备传给下一位。 |
| 联机对战 | 2–20 | 打开在线版，房主创建房间，其他玩家输入四位房间号加入。 |

单机游玩只需下载根目录的 [index.html](index.html)，无需安装依赖。本地战绩保存在当前浏览器。跨设备联机需要连接房间服务。

<details>
<summary>查看手机画面与自动模式演示</summary>

<img src="preview-mobile.png" alt="手机端牌桌" width="300">

[查看自动模式演示（早期界面）](gif-auto.gif)

</details>

## 玩法

默认一桌 63 份奖品，包含 1 份状元。普通奖项领完后，再博到同级也不补发。状元按每位玩家**最近一次**博出的状元成绩比较，同分先得者保留。再次博出较小的状元，可能把头名让给别人。

所有普通奖品发完且状元已有归属时，从下一位玩家开始收官。每人再博一次，最后结算。

<details>
<summary>查看默认份数和理论概率</summary>

| 奖项 | 说明 | 份数 | 概率 | 几种骰面 |
|---|---|---|---|---|
| 状元插金花 | 四粒红四带两粒红一（**最大**） | 1 | 0.032% | 15 |
| 六抔红 | 六粒全是红四点 | 共享状元 | 0.002% | 1 |
| 遍地锦 | 六粒全是红一点 | 共享状元 | 0.002% | 1 |
| 黑六勃 | 六粒相同黑点数（二/三/五/六各一种） | 共享状元 | 0.009% | **4** |
| 五红（五王） | 五粒红四，比带点 | 共享状元 | 0.064% | 30 |
| 五子登科 | 五粒相同，比剩余那颗 | 共享状元 | 0.322% | 150 |
| 四点红 | 四粒红四，比另外两颗之和 | 共享状元 | 0.772% | 360 |
| 对堂 | 一二三四五六各一粒 | 2 | 1.54% | 720 |
| 三红 | 三粒红四 | 4 | 5.36% | 2500 |
| 四进 | 四粒相同（四点除外） | 8 | 4.02% | 1875 |
| 二举 | 两粒红四 | 16 | 19.93% | 9300 |
| 一秀 | 一粒红四 | 32 | 37.29% | 17400 |

前七种结果共用一个状元名额。表中概率按 46,656 种有序骰面组合计算并四舍五入。另有 14,300 种组合不中奖，约占 30.65%。奖池余量不影响掷骰概率。

</details>

## 联机行为

- 新版 WebSocket 房间采用房主开局时的奖品数量。服务器生成骰子、核对轮次并记录奖池，浏览器根据已确认的事件显示结果。
- 玩家掉线或连续 15 秒未操作时可进入托管。最多代博 5 把，之后轮到该玩家时跳过。首次代博满 2 分钟后，重连只能观战本局。
- 短暂掉线可重连补齐进度。主动中途退房会解散本局。结算后房主可让原班人马再来一局。
- 协议随建房版本确定。旧版创建的房间仍使用旧规则。加入新版房间前请刷新网页，旧 H5 内嵌副本需更新才能使用新版联机。四位房间号适合熟人游戏。

## 开发

使用 Node.js 24 和 npm。以下命令在仓库根目录执行。

```bash
npm --prefix cf ci
npm --prefix cf run build
npm --prefix cf start
```

打开 [本地游戏](http://127.0.0.1:8911/?ws=ws%3A%2F%2F127.0.0.1%3A8911%2Fws) 测试本地房间。请保留 `ws` 参数，普通页面默认连接线上服务。可添加 `&demo=8` 预览一桌已博过 8 把的游戏。

| 要改什么 | 入口 |
| --- | --- |
| 页面、样式和脚本顺序 | [page.html](src/page.html)、[game.css](src/game.css) |
| 奖项、判定和结算 | [config.js](src/config.js)、[rules.js](src/rules.js)、[game.js](src/game.js) |
| 骰子、碰撞和声音 | [dice.js](src/dice.js)、[physics.js](src/physics.js)、[sound.js](src/sound.js) |
| 联机与回合 | [浏览器](src/network.js)、[房间服务](cf/src/worker.js)、[回合处理](cf/src/turn.mjs) |
| 单文件构建 | [build.cjs](cf/build.cjs) |

修改 `src/` 后运行构建，提交源码和根目录 `index.html`。构建还会生成 Worker 的静态页面和共享判奖模块，这两份产物由 Git 忽略。H5 可将单文件按 UTF-8 编码后嵌入 `iframe.srcdoc`，已有快照不会自动更新。

## 验证和发布

| 命令 | 验证范围 |
| --- | --- |
| `node cf/build.cjs --check` | 已提交的单文件与源码是否一致 |
| `npm --prefix cf test` | 构建、5 项托管、5 项回合和 59 项协议测试 |
| `bash tools/run_probes.sh` | 13 组 Chrome 探针，含判奖穷举、首屏点击和窄屏布局 |
| `node tools/test-embed.cjs` | H5 嵌入、开局、掷骰和对堂判定 |

浏览器测试可用环境变量 `CHROME` 指定浏览器可执行文件。运行本地服务后还可打开 [双端联机测试](http://127.0.0.1:8911/dev/__e2e.html)。音频恢复专项测试见 [脚本说明](tools/audio-recovery-check.js)。

[GitHub Actions](.github/workflows/check.yml) 在分支推送和 PR 时执行回归。合入 `main` 后，GitHub Pages 和 Cloudflare 各自先验证再发布，Cloudflare 仅在相关文件变化时触发。自建服务需替换域名、账号和客户端地址，并配置 `CLOUDFLARE_API_TOKEN`。详见 [部署与协议](cf/README.md) 和 [运行成本与容量](docs/operations.md)。
