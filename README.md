# 王者 5V5 内战 · 实时随机组队

专为微信群开黑场景打造的 **王者荣耀 5V5 内战实时随机分队** 网页应用。免登录点开即用，严格凑齐 10 人后由房主一键开抽，全员手机同步播放洗牌与逐个翻牌入队动画。

## 核心功能

- **免登录房间链接**：房主创建房间后一键复制链接发微信群，群友填昵称即加入；`localStorage` 记住本机身份与昵称，切后台或刷新自动重连不掉座。
- **严格 10 人满员抽签**：仅限 10 个座位，禁止同房间重名；第 11 人起自动进入围观模式，可实时观看洗牌与对阵结果。
- **房主防误触管理**：支持帮群友**代加/补位**、**踢人**、**移交房主**；房主主动退出座位时自动顺延给下一位在线真实玩家。
- **全员同步翻牌动画**：服务端 Fisher-Yates 洗牌并广播统一时间戳，蓝红两队交替逐个翻牌展示，王者暗黑电竞风格专为手机竖屏优化。

## 本地运行与预览

```bash
# 1. 安装依赖
npm install

# 2. 构建前端与服务端
npm run build

# 3. 启动生产服务（默认端口 3000）
npm start
```

启动后访问：`http://localhost:3000`

开发模式（前后端热更新）：

```bash
# 终端 1：启动后端 WebSocket + Express 服务
npm run dev:server

# 终端 2：启动 Vite 前端（端口 5173，已自动代理 /ws 与 /api）
npm run dev:client
```

## 免费部署指南

本项目采用单端口自包含架构（Express + WebSocket 托管同一端口），无数据库依赖，可免费部署到以下平台：

### 方案 A：Render（永久免费，支持 Upstash 持久化与定时保活）

1. 将本仓库推送到 GitHub。
2. 登录 [Render](https://render.com)，点击 **New + → Blueprint**（或 **Web Service**）。
3. 关联你的 GitHub 仓库，Render 会自动识别 `render.yaml`：
   - Build Command: `npm install --include=dev && npm run build`
   - Start Command: `npm start`
4. 部署完成后即可获得 `https://xxx.onrender.com` 专属 HTTPS 链接，直接发微信群即可使用。

#### 永久防休眠与重启恢复（完全免费组合）

1. **Upstash Redis 免费存储（重启后自动恢复等候区与分组数据）**：
   - 注册 [Upstash](https://upstash.com) 免费账号并创建一个 Redis 数据库，在详情页复制 `UPSTASH_REDIS_REST_URL` 和 `UPSTASH_REDIS_REST_TOKEN`。
   - 在 Render 服务的 **Environment** 中添加：
     - `UPSTASH_REDIS_REST_URL`
     - `UPSTASH_REDIS_REST_TOKEN`
     - `UPSTASH_REDIS_KEY`（可选，默认 `hok5v5:room:MAIN`）
   - 配置后，每次入座、改名、房主变更与 5v5 分组都会自动写入 Upstash；服务重启后访问 `/api/health` 可看到 `"storage":"upstash","hydrated":true`。
2. **cron-job.org 免费保活（避免 15 分钟无访问休眠）**：
   - 注册 [cron-job.org](https://cron-job.org)，新建 Cronjob，URL 填 `https://你的域名/api/health`，执行频率设为每 **10 分钟** 一次即可。
   - 注：只要 Render 账号下仅运行 1 个免费 Web Service，每月 750 小时免费额度刚好覆盖全月 24 小时在线。

### 方案 B：ClawCloud Run（国内访问快、支持容器不休眠）

1. 将本仓库推送到 GitHub（或构建 Docker 镜像）。
2. 使用 GitHub 账号登录 ClawCloud Run，选择使用仓库内的 `Dockerfile` 部署，开放端口填 `3000`。
3. 绑定默认分配的 HTTPS 域名后即可在微信内快速打开并支持 WSS 实时同步。

## 微信授权自动获取头像与昵称配置

系统已内置 **微信公众号网页授权（OAuth 2.0 `snsapi_userinfo`）** 完整后端与前端流程：

- 未配置微信环境变量时，自动使用**免登录模式**（填昵称即入座，支持本地头像首字徽章）。
- 配置好以下环境变量后，群友在微信内打开页面将**自动跳转微信授权**并获取微信头像与昵称：

| 环境变量 | 说明 |
| --- | --- |
| `WECHAT_APP_ID` | 微信公众号 / 测试号 AppID |
| `WECHAT_APP_SECRET` | 微信公众号 / 测试号 AppSecret |
| `SESSION_SECRET` | 可选，用于签发登录 Cookie 的密钥 |
| `WECHAT_VERIFY_NAME` | 可选，微信网页授权域名校验文件名（如 `MP_verify_xxxx.txt`） |
| `WECHAT_VERIFY_CONTENT` | 可选，微信域名校验文件内容 |

### 两种接入方式

1. **正式线上使用（需已认证微信服务号 + 已备案域名）**：
   - 在微信公众平台 → 设置与开发 → 公众号设置 → 功能设置 → **网页授权域名** 中填写你的线上域名，并将校验文件名与内容填入 `WECHAT_VERIFY_NAME` 与 `WECHAT_VERIFY_CONTENT`（无需改代码）。
   - 部署时配置好 `WECHAT_APP_ID` 和 `WECHAT_APP_SECRET` 即可。
2. **个人免费体验/内测（微信公众平台测试号）**：
   - 无需企业认证与域名备案，用微信扫码登录 [微信公众平台接口测试帐号](https://mp.weixin.qq.com/debug/cgi-bin/sandbox?t=sandbox/login) 即可免费拿到 `appID` 和 `appsecret`。
   - 在测试号页面下方找到「网页授权获取用户基本信息」→ 修改授权回调页面域名（填写你的公网域名，如内网穿透域名或部署后的域名，不要带 `http://`）。
   - 用微信关注该测试号二维码后，在微信里打开网页即可弹出授权并自动拉取真实微信头像与昵称。

