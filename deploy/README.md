# 2 核 2G 香港服务器 Demo 部署

> 本页前半部分保留原有 2 GB 轻量 Node Demo 方案。复赛 `required` openJiuwen 模式应使用后文的双服务 Compose 方案，建议至少 4 GB 内存。

## 复赛 openJiuwen 双服务部署

该方案把知径主应用与 Python openJiuwen sidecar 放在两个容器中，只有主应用通过 `127.0.0.1` 暴露端口；sidecar 只在 Compose 私有网络可见。主应用强制 `OPENJIUWEN_DIGEST_MODE=required`，sidecar 不可用时不会静默回退为直连模型。

准备环境文件：

```bash
cp deploy/.env.openjiuwen.example deploy/.env.openjiuwen
# 填写独立随机令牌、体验码、会话密钥和模型密钥
```

构建并启动：

```bash
docker compose --env-file deploy/.env.openjiuwen -f deploy/compose.openjiuwen.yml up -d --build
docker compose --env-file deploy/.env.openjiuwen -f deploy/compose.openjiuwen.yml ps
curl http://127.0.0.1:3000/api/health
```

查看脱敏日志与停止服务：

```bash
docker compose --env-file deploy/.env.openjiuwen -f deploy/compose.openjiuwen.yml logs --tail=100 app openjiuwen
docker compose --env-file deploy/.env.openjiuwen -f deploy/compose.openjiuwen.yml down
```

运行边界：

- 建议 2～4 核、至少 4 GB 内存和 15 GB 可用磁盘；sidecar 依赖较重，不再适用下文的 2 GB 单机目标。
- `OPENJIUWEN_SERVICE_TOKEN` 与 `DEMO_SESSION_SECRET` 必须分别生成，不得复用。
- Compose 内部使用私有 HTTP，公网入口仍必须通过 Cloudflare Tunnel 或 HTTPS 反向代理。
- `read_only`、`no-new-privileges`、内存上限与临时文件系统已默认启用。
- 首次构建需下载 Node、Python 和 openJiuwen 依赖；正式部署应把镜像固定到可信制品仓库并保留镜像摘要。

---

## 运行边界

这个部署目标是公开展示和小规模邀请体验，不是商业化多用户生产系统。

- 单个 Node/Vinext 进程，内存上限 1.1 GB。
- Cloudflare Tunnel 连接 `127.0.0.1:3000`，源站不开放应用端口。
- 不运行 PostgreSQL、Redis、对象存储或 Nginx。
- 用户知识图谱、对话、上传文档解析结果仍保存在当前浏览器；清理浏览器数据或更换设备不会自动恢复。
- 服务端只保存管理员模型密钥；体验入口使用共享体验码和 7 天签名 Cookie。

## 服务器最低准备

推荐 Ubuntu 24.04 LTS、Node.js 22、pnpm 11、`cloudflared` 和至少 10 GB 可用磁盘。2 GB 内存可以运行 Demo，但首次依赖安装和构建可能超过运行期内存，建议增加 2 GB swap；swap 只用于防止构建被杀，不代表可以提高并发。

创建专用用户和目录：

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin zhijing
sudo mkdir -p /opt/zhijing/current /etc/zhijing
sudo chown -R zhijing:zhijing /opt/zhijing
sudo chmod 750 /etc/zhijing
```

## 构建

将代码同步到 `/opt/zhijing/current` 后，以 `zhijing` 用户执行：

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm build
```

复制 [`.env.demo.example`](../.env.demo.example) 为 `/etc/zhijing/zhijing.env`，填写随机体验码、至少 32 字符的随机会话密钥和管理员模型密钥，然后设置：

```bash
sudo chown root:zhijing /etc/zhijing/zhijing.env
sudo chmod 640 /etc/zhijing/zhijing.env
```

不要把真实环境文件放入项目目录、Git、聊天记录或前端构建变量。

## 应用服务

```bash
sudo cp deploy/systemd/zhijing-openjiuwen.service /etc/systemd/system/
sudo cp deploy/systemd/zhijing-demo.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now zhijing-openjiuwen zhijing-demo
curl http://127.0.0.1:3000/api/health
```

非容器部署时，openJiuwen sidecar 使用 `/opt/zhijing/venv` 中的 Python 3.11+
虚拟环境，并与主应用共用 `/etc/zhijing/zhijing.env`。环境文件需同时提供
`OPENJIUWEN_API_BASE`、`OPENJIUWEN_API_KEY`、`OPENJIUWEN_MODEL`、
`OPENJIUWEN_ALLOWED_MODELS` 与 `OPENJIUWEN_SERVICE_TOKEN`；sidecar 仅监听
`127.0.0.1`。端口由 `OPENJIUWEN_PORT` 指定，主应用的
`OPENJIUWEN_SIDECAR_URL` 必须与之保持一致；若现有 Cloudflare Tunnel 已占用
`8765`，可把 sidecar 改为 `8766`，并让 Nginx 在 `127.0.0.1:8765` 接收 Tunnel
流量。

更新版本时先构建，再执行 `sudo systemctl restart zhijing-demo`。服务异常退出会自动重启；连续 OOM 时必须降低并发或迁移构建过程，不能简单提高 Node 内存上限。

## Cloudflare Tunnel

1. 域名接入 Cloudflare。
2. 创建名为 `zhijing-demo` 的 Tunnel。
3. 把 [`config.example.yml`](./cloudflared/config.example.yml) 复制为 `/etc/cloudflared/config.yml`，替换 Tunnel UUID、凭证路径和体验域名。
4. 安装并启动 `cloudflared` systemd 服务。
5. 在 Cloudflare 为体验域名创建指向 Tunnel 的路由。

防火墙只保留 SSH；应用的 3000 端口不要对公网开放。服务器必须允许 `cloudflared` 向外连接 7844 端口。

## 上线验收

- 未登录打开工作台会跳转到登录页。
- 错误体验码不能创建 Cookie；同一 IP 10 分钟最多失败 8 次。
- Cookie 使用 HttpOnly、SameSite=Lax 和 HTTPS 下的 Secure 属性。
- 未登录不能直接调用聊天、知识问答、初始图谱、Digest 或文档解析 API。
- 切换账号会清除服务端签名 Cookie和本地当前账户指针。
- 服务重启后签名 Cookie仍可验证。
- Cloudflare Tunnel 停止时源站应用端口不能从公网访问。

## 明确限制

- 共享体验码不是正式账户系统；泄露后应立即更换体验码。
- 浏览器本地数据没有跨设备同步和服务端找回。
- 单进程内存限流在重启后清零。
- 适合约 5～20 名受邀用户的低并发体验，不对可用性或数据永久保存作商业承诺。
