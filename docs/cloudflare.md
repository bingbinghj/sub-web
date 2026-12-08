# 在 Cloudflare 控制台直接部署订阅转换

推荐使用 **Workers 的 Git 集成**：在 Cloudflare 导入 `bingbinghj/sub-web`，Cloudflare 自动安装依赖、构建和部署；以后仓库 `master` 更新时自动重新部署。整个部署流程在 Cloudflare 控制台完成，无需在 GitHub 设置 Cloudflare API 令牌，也无需在本机运行命令。

仓库已经包含 Workers 静态资源配置。标题「订阅转换」、默认基础模式、显示 `api.chihui.de` 的后端地址，以及留空时使用 Full.ini 的默认规则均已配置好，不需要另外填写 `VITE_*` 环境变量。

## 1. 导入仓库

1. 登录 Cloudflare，进入 **Workers & Pages（Workers 和 Pages）**。
2. 点击 **Create application（创建应用程序）**。
3. 选择 **Continue with GitHub / GitHub（使用 GitHub 继续）**。如果还没有绑定 GitHub，点击 **Add GitHub Account** 完成授权，允许 Cloudflare 访问 `bingbinghj/sub-web`。
4. 选择 `bingbinghj/sub-web`，点击 **Next（下一步）**。这是已经维护好的 fork，不需要再同步覆盖或创建一个新的副本。

## 2. 填写构建设置

按下表填写；若界面折叠了设置，展开构建配置或高级设置。

| 字段 | 填写内容 |
| --- | --- |
| Worker / 项目名称 | `sub-web`，与仓库 `wrangler.jsonc` 中的名称一致 |
| Production branch / 生产分支 | `master` |
| Root directory / 根目录 | 仓库根目录，留空或 `/` |
| Build command / 构建命令 | `yarn build` |
| Deploy command / 部署命令 | `npx wrangler@4.171.1 deploy` |

添加下列**构建环境变量**：

| 名称 | 值 |
| --- | --- |
| `NODE_VERSION` | `24` |
| `YARN_VERSION` | `1.22.22` |

Node 版本也已在 `.nvmrc` 中指定为 24。仓库 `package.json` 已通过 `"packageManager": "yarn@1.22.22"` 指定 Yarn 版本；填写 `YARN_VERSION` 可以同时覆盖现有项目或构建环境中的其他默认版本。

如果创建项目时没有提供构建变量输入框，先完成创建，然后进入 **该 Worker → Settings（设置）→ Build（构建）→ Build Variables and Secrets（构建变量和密钥）** 添加上面两个变量，再发起新构建。不要把 `YARN_VERSION` 只填写到 Worker 的运行时变量中；依赖安装发生在构建阶段。

点击 **Save and Deploy（保存并部署）**。Cloudflare 会自动安装依赖，所以构建命令只需 `yarn build`。

## 3. 已创建项目出现 Yarn 4 / YN0028 报错时

如果日志出现以下内容：

```text
Detected ... yarn@4.18.1
Migrated your project to the latest Yarn version
YN0028: The lockfile would have been modified by this install
```

原因是 Cloudflare 自动安装依赖时选择了 Yarn 4，而此仓库保留 Yarn 1 的锁文件。Yarn 4 尝试迁移锁文件，被构建环境的不可变安装要求拒绝。这个失败发生在执行你的构建命令之前，单独修改 `yarn build` 不能解决它。

按以下步骤修正现有 Worker：

1. 打开 **Workers & Pages → 该 Worker → Settings → Build**。
2. 确认 Git 仓库为 `bingbinghj/sub-web`，生产分支为 `master`，根目录为仓库根目录。
3. 在 **Build Variables and Secrets** 添加或修改 `YARN_VERSION=1.22.22`；已有的 `4.x` 值应改成 `1.22.22`。`NODE_VERSION` 保持 `24`。
4. 确认构建命令为 `yarn build`，部署命令为 `npx wrangler@4.171.1 deploy`。
5. 保存设置，回到构建记录发起最新 `master` 的构建。不要关闭锁文件保护，也不需要删除 `yarn.lock`。
6. 新日志中应看到 Yarn `1.22.22`，随后依赖安装、Vite 构建与 Wrangler 部署依次成功。

本仓库的自动上游同步也会保护 `packageManager` 版本，避免后续更新再次丢失这一设置。

## 4. 打开网站并绑定自己的域名

构建与部署成功后，打开 Cloudflare 提供的实际 `workers.dev` 地址。

绑定自己的域名：

1. 打开 **Workers & Pages → 该 Worker → Settings → Domains & Routes（域名和路由）**。
2. 点击 **Add（添加）→ Custom Domain（自定义域名）**。
3. 输入例如 `sub.example.com`，点击 **Add Custom Domain**。该域名需要属于你的 Cloudflare DNS zone。
4. 等待 DNS 和证书状态正常后，使用 HTTPS 打开该域名。

Cloudflare 托管的是订阅转换前端。生成的转换链接仍使用 `https://api.chihui.de/sub?`，默认规则仍来自 `https://raw.githubusercontent.com/bingbinghj/Rule/refs/heads/main/Full.ini`。

## 5. 部署后检查

1. 浏览器标题和页面标题均应显示「订阅转换」。
2. 首次打开应选中「基础模式」。
3. 输入合法订阅地址并点击「生成订阅链接」；结果应使用 `https://api.chihui.de/sub?`，`config` 参数解码后应为上面的 Full.ini 地址。
4. 切换「进阶模式」，后端应显示 `api.chihui.de`，远程配置初始未选择。手动选择其他配置后使用所选配置，清空后恢复 Full.ini。
5. 在手机和电脑上刷新页面，确认页面和资源正常加载。打开 `/config/ACL4SSR.ini` 应可以读取保留的本地规则文件。

如果前端正常打开，但生成链接访问失败，检查转换后端的状态码与 CORS。前端部署成功不代表转换后端的所有请求都已经验证成功。

## 6. 以后自动更新

Cloudflare 的 Git 集成监视生产分支 `master`。本仓库更新后，Cloudflare 会创建新的生产构建，无需上传文件或填写部署令牌。

仓库中的 **Sync upstream safely** 每天 04:23 UTC（北京时间 12:23）检查 `CareyWang/sub-web`；GitHub 定时任务可能延迟。也可以打开仓库 **Actions → Sync upstream safely → Run workflow**，选择 `master` 手动检查。

同步使用三方合并并保留 fork 历史。只有候选通过默认配置、规则保留、包管理器版本、构建和浏览器测试后才更新 `master`；上游已同步时显示 `noop`。发生合并冲突，或上游更改受保护的工作流、测试、本地规则及包管理器版本时，正式分支保持原样并等待审查。不要使用会覆盖这些定制的强制同步操作。

网站部署本身不需要 GitHub Actions。上面的 Actions 负责仓库检查和上游同步；网站发布由 Cloudflare 的 Git 集成完成。

## 可选：直接部署到 Cloudflare Pages

如果偏好 Pages，也可以全程使用 Cloudflare 控制台：

1. 打开 **Workers & Pages → Create application**。
2. 在页面底部选择 **Get started / Continue to Pages**，再点击 **Import an existing Git repository → GitHub**。
3. 授权并选择 `bingbinghj/sub-web`，生产分支选 `master`。
4. 根目录留空，构建命令填 `yarn build`，输出目录填 `dist`。
5. 设置构建变量 `NODE_VERSION=24` 和 `YARN_VERSION=1.22.22`。Pages 的构建系统不保证按 `packageManager` 选版本，所以这里必须指定 `YARN_VERSION`。
6. 点击 **Save and Deploy**，成功后访问实际 `pages.dev` 地址。

已经创建的 Pages 项目可在 **Settings → Variables and Secrets** 修改变量，并为生产环境配置上述值；如果启用预览构建，也为预览环境配置相同版本。Pages 不需要 Wrangler 部署命令。

Pages 自定义域名路径是 **该 Pages 项目 → Custom domains → Set up a custom domain**。先在项目中绑定域名，再按提示完成 DNS。

## 官方参考

- [Workers 构建环境与版本设置](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)
- [Workers Git 构建](https://developers.cloudflare.com/workers/ci-cd/builds/)
- [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/get-started/)
- [Workers 自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
- [Pages Git 集成](https://developers.cloudflare.com/pages/get-started/git-integration/)
- [Pages 构建环境与 Yarn 版本设置](https://developers.cloudflare.com/pages/configuration/build-image/)
- [Pages 自定义域名](https://developers.cloudflare.com/pages/configuration/custom-domains/)
