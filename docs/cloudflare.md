# Cloudflare 部署与上游同步

仓库可部署为 Workers Static Assets，也可部署到 Pages。前端仍使用中文标题、基础模式、`https://api.chihui.de` 后端和 `Full.ini` 默认规则。Cloudflare 只托管前端；订阅转换服务由配置的后端提供。当前仓库没有配置 Cloudflare 账户凭据，因此配置就绪不代表已经上线。

## 推荐：Pages Git integration

这种方式由 Cloudflare 连接 GitHub，`master` 更新后自动构建部署，无需在 GitHub 设置 Cloudflare token。以下按钮名称来自 Cloudflare 官方当前文档；界面语言不同可能显示对应中文名称。

1. 登录 Cloudflare Dashboard，进入 **Workers & Pages**，选择 **Create application**（若显示）。
2. 在页面底部选择 **Get started** 或 **Continue to Pages**，再选择 **Import an existing Git repository → GitHub**。
3. 按提示授权 Cloudflare GitHub App；可只授权 `bingbinghj/sub-web`，然后选择该仓库。
4. 项目名称可用 `sub-web`，**Production branch** 选择 `master`。框架预设可选 Vue/Vite，以下表格中的实际值为准。

| 设置 | 值 |
| --- | --- |
| Root directory | 仓库根目录，留空即可 |
| Build command | `yarn build` |
| Build output directory | `dist` |
| 环境变量 `NODE_VERSION` | `24` |

5. 在 **Environment variables (optional)** 添加 `NODE_VERSION=24`。这只是构建工具版本；中文标题、默认 API、基础模式和 Full.ini 已保存在仓库内，无需新增或修改任何 `VITE_*` 变量。
6. 选择 **Save and Deploy**。在部署日志中确认安装依赖、构建、上传全部成功，然后打开 Cloudflare 显示的实际 `pages.dev` 地址。
7. 后续在该项目的 **Settings** 中调整生产分支、构建设置或环境变量。生产部署与 preview 部署可分别配置；发布时检查部署记录的分支确实为 `master`。

Cloudflare 会安装项目依赖。Pages 在没有顶层 `404.html` 时提供 SPA 回退；本项目不添加该文件。Pages Git integration 项目和 Direct Upload 项目的创建方式不能切换；如以后改用自己的 CI，已有 Git integration 项目可以禁用自动部署后使用 Wrangler 直接发布。

## Workers Git integration

1. 在 Cloudflare Dashboard 打开 **Workers & Pages → Create application → GitHub**，按提示授权并选择 `bingbinghj/sub-web`。
2. Worker 名称使用 `sub-web`，与仓库 `wrangler.jsonc` 的 `name` 一致。配置生产分支和构建设置：

| 设置 | 值 |
| --- | --- |
| Production branch | `master` |
| Root directory | 仓库根目录 |
| Build command | `yarn install --frozen-lockfile && yarn build` |
| Deploy command | `npx wrangler@4.171.1 deploy` |
| 构建环境变量 `NODE_VERSION` | `24` |

3. 选择 **Save and Deploy**。构建及部署成功后，打开界面提供的实际 `workers.dev` 地址。
4. 如已经创建 Worker，进入该 Worker 的 **Settings → Builds → Connect**，再连接仓库并填写同样的设置。

`wrangler.jsonc` 使用 `assets.directory: ./dist`，并设置 `single-page-application` 回退，支持 Vue Router history 地址刷新。纯静态站点不需要 Worker `main` 入口或绑定。这里部署的是前端静态资源。

## 本机通过 Wrangler 部署 Workers

本机需已安装 Node.js 24 和 Yarn 1。首次部署时登录自己的 Cloudflare 账户：

```sh
git clone https://github.com/bingbinghj/sub-web.git
cd sub-web
yarn install --frozen-lockfile
yarn build
npx wrangler@4.171.1 login
npx wrangler@4.171.1 deploy
```

如本机已经有该仓库，直接从安装依赖和构建开始。`login` 会打开浏览器授权；`deploy` 成功后，终端会显示真实部署地址。只运行 `deploy --dry-run` 会验证配置与静态产物，不会发布站点。

## GitHub Actions 自动部署

这种方式由仓库的 **Deploy Cloudflare** 工作流发布。Pages Git integration、Workers Git integration 和 GitHub Actions 建议选择一种作为生产发布来源，避免重复发布。

1. 在 Cloudflare 个人资料的 **API Tokens → Create Token → Create Custom Token** 创建 token；账户资源限定到自己的目标账户。Workers 静态部署使用 **Account → Workers Scripts → Edit** 权限；Pages 部署使用 **Account → Cloudflare Pages → Edit**。从 Cloudflare Dashboard 获取目标账户的 **Account ID**。
2. 在 GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret** 添加两个 secrets：

| Secret | 内容 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | 仅对目标账户授予 Workers Scripts Edit 的 API token；按实际功能增加最低必要权限 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 账户 ID |

3. 默认目标是 Workers，名称是 `sub-web`。如需修改，在同页 **Variables → New repository variable** 添加 `CLOUDFLARE_WORKER_NAME`。部署 Pages 时设置下节中的 variables。
4. 打开 GitHub **Actions → Deploy Cloudflare → Run workflow**，分支选择 `master`，再选择 **Run workflow**。检查 build 和 deploy job 均成功，并从 Wrangler 日志打开实际地址。

不需要把 token 写入 `.env`、前端代码或 `wrangler.jsonc`。

**Deploy Cloudflare** 工作流在 `master` push 或手动运行时执行。未设置两个 secrets 时会成功跳过部署并在 Actions 摘要说明。配置齐全后，先在没有 Cloudflare 凭据的 job 中安装依赖、检查代码、运行 Node 回归和浏览器测试、构建 `dist/`；独立部署 job 只下载静态产物并执行固定版本 Wrangler，不检出源码或运行项目构建脚本。

## Pages Direct Upload 与 Actions

先创建 Pages Direct Upload 项目。有两种方式：

- 控制台：完成 `yarn build` 后，打开 **Workers & Pages → Create application → Get started → Drag and drop your files**，输入项目名称，将 `dist` 文件夹拖入上传区域并选择 **Deploy site**。
- CLI：本机执行 `npx wrangler@4.171.1 login`，再创建项目：

```sh
npx wrangler@4.171.1 pages project create sub-web --production-branch master
```

给仓库添加上述两个 secrets；token 对目标账户使用 **Cloudflare Pages Edit** 权限。再设置两个 variables：`CLOUDFLARE_DEPLOY_TARGET=pages`、`CLOUDFLARE_PAGES_PROJECT=实际项目名称`。现有 **Deploy Cloudflare** 工作流会改用 `wrangler pages deploy dist`。项目名称应为已创建的 Pages 项目名称。CLI 创建的空项目会在首次运行该工作流成功后获得实际部署。

前端可通过构建时 `VITE_*` 环境变量或 `public/config.js` 的运行时配置调整。任何打进前端的值都会公开给浏览器，部署 token 应始终留在 GitHub secrets 中。默认配置已经满足本 fork 的要求。

## 自定义域名

Pages：打开 **Workers & Pages → 该 Pages 项目 → Custom domains → Set up a custom domain**，输入例如 `sub.example.com`，选择 **Continue** 并按提示完成 DNS。根域名需要把该域名作为 Cloudflare zone 并配置 Cloudflare nameservers；子域名可以按官方提示使用 CNAME。应先在 Pages 项目中绑定域名，再配置外部 DNS。

Workers：打开 **Workers & Pages → 该 Worker → Settings → Domains & Routes → Add → Custom Domain**，输入域名并选择 **Add Custom Domain**。域名应位于自己的 Cloudflare DNS zone，Cloudflare 会创建所需 DNS 记录。

等待域名与证书状态正常后，用 HTTPS 打开页面。自定义域名映射的是前端；生成的转换链接仍使用默认 `https://api.chihui.de/sub?`，Full.ini 仍来自规则仓库。部署前端不需要重新部署或改名这两个服务。

## 部署后验收

- 从成功部署记录打开真实地址，浏览器标题和卡片标题均应为“订阅转换”。
- 首次打开选中“基础模式”；输入合法订阅地址并点击“生成订阅链接”，生成 URL 的主机应为 `api.chihui.de`，`config` 参数解码后应为 `https://raw.githubusercontent.com/bingbinghj/Rule/refs/heads/main/Full.ini`。
- 切换“进阶模式”可选择其他规则并输入自定义后端；清空规则选择后生成链接会恢复 Full.ini 默认。
- 刷新页面检查静态资源能加载；打开 `/config/ACL4SSR.ini` 应能读到保留的本地规则文件。
- 如转换服务请求失败，在浏览器 Network 检查 `api.chihui.de` 的状态码与 CORS；前端部署成功与后端可用性分别通过页面和转换请求验证。
- GitHub Actions 方式还应确认 workflow 的 deploy job 成功。缺少 secrets 时看到 skipped 是正常的未部署状态；dry run 通过也只表示配置可用。

## 每日同步 CareyWang/sub-web

**Sync upstream safely** 每天 04:23 UTC（北京时间 12:23）运行，也可在 Actions 中手动运行；GitHub 的定时运行可能有延迟。双方默认分支均为 `master`。

手动检查更新：打开仓库 **Actions → Sync upstream safely → Run workflow**，选择 `master` 后运行。首次使用 fork 时若出现启用工作流提示，先选择 **Enable workflow**。查看该次运行的摘要：`noop` 表示上游已经同步，`ready` 表示候选将继续接受验证；只有验证和 publish 都成功才会更新 `master`。连接了 Cloudflare Git integration 的项目随后按生产分支更新构建；Actions 部署方式则由同步流程显式触发。

同步使用普通三方 merge，把最新上游作为第二父提交，保留 fork 历史。候选分支先在独立 worktree 中生成，生产 `master` 在验证完成前不会更新。没有使用硬重置、强制推送或优先上游的 `theirs` 策略。

候选必须满足以下条件：

- `.github/workflows`、同步脚本、Wrangler 配置和 fork 的回归/E2E 契约保持原样；上游新增或改动 workflow 需要人工审查。
- 从同步前的 fork 父提交动态读取 `public/config/` 已跟踪文件，并检查这些本地规则文件未修改或丢失。允许上游增加新规则文件。
- 从原 fork 父提交读取 `REMOTE_CONFIGS`，所有原有分组的 label/value 选项必须继续存在，允许追加上游选项。只解析配置数据，不执行候选配置 JavaScript。
- 从原 fork 父提交恢复默认模式、标题、后端、Full.ini 等行为契约，运行 Node 回归、lint、生产构建及 Playwright 浏览器测试。

准备和验证 job 只有 `contents: read`，且 checkout 不保留 token；没有 Cloudflare secrets。最后的发布 job 使用同步前的 fork 脚本重新校验候选和两个父提交，仅在远程 `master` 仍等于原父提交时正常 push。发布 job 不执行候选代码。这样上游代码或 workflow 无法在预检中获得仓库写 token 或 Cloudflare 部署凭据。

`GITHUB_TOKEN` 的 push 不会自动触发普通 push Actions。同步发布后会显式 `workflow_dispatch` 调用 **Build**、**Docker**、**Deploy Cloudflare**。Cloudflare secrets 没有配置时，该部署仍会正常跳过。无需另建 PAT。

如发生冲突、定制守护失败或验证失败，`master` 保持原提交，Actions 显示失败。下载该次运行的 `upstream-sync-运行编号` artifact 查看 `manifest.json`、`merge.log`、`changes.patch`、`conflicts.txt` 和 Git bundle。冲突 artifact 含 `review.bundle`，已合并但守护不通过时含 `candidate.bundle`。这些产物保留 30 天，用于在本机还原双方提交并审查；不把未经验证的上游 workflow 推入仓库分支。

本机还原 artifact 的上游和 fork 提交示例：

```sh
git fetch /path/to/review.bundle refs/upstream-sync/base:refs/remotes/review/base refs/upstream-sync/upstream:refs/remotes/review/upstream
git switch -c review-upstream refs/remotes/review/base
git merge --no-ff refs/remotes/review/upstream
```

若本仓库禁止 Actions 写入代码，或 `master` 有强制 PR/签名/其他分支保护规则，自动发布会失败并保留待审查产物；应按仓库实际规则处理，而不是关闭保护。GitHub 也可能在公共仓库长期不活动后停用定时 workflow，需要在 Actions 中重新启用。

## 官方依据

- [Workers Static Assets 入门](https://developers.cloudflare.com/workers/static-assets/get-started/)
- [Wrangler 配置：Assets 与 SPA fallback](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Workers Git 构建](https://developers.cloudflare.com/workers/ci-cd/builds/)
- [Pages Git integration 创建步骤](https://developers.cloudflare.com/pages/get-started/git-integration/)
- [Pages 构建配置与框架目录](https://developers.cloudflare.com/pages/configuration/build-configuration/)
- [Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Pages 路由与 SPA 默认行为](https://developers.cloudflare.com/pages/configuration/serving-pages/)
- [Pages 自定义域名](https://developers.cloudflare.com/pages/configuration/custom-domains/)
- [Workers 自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
- [GitHub Actions：GITHUB_TOKEN 与 workflow_dispatch 触发](https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/triggering-a-workflow)
- [GitHub Actions：不可信代码、最小权限与 SHA 固定](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions)

Workers 兼容日期固定为 `2026-12-07`。新增 workflow 的 actions 已固定到官方仓库完整 commit SHA；Wrangler 固定为 `4.171.1`，升级时应重新验证构建与部署配置。
