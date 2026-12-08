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

## 4. `_redirects` / Infinite loop 报错时

如果 Wrangler 部署报错：

```text
Invalid _redirects configuration
Line 2: Infinite loop detected in this rule
```

原因是旧的 `public/_redirects` 中 `/* /index.html 200` 被复制到构建产物；Cloudflare 的 HTML 地址规范化与该重写冲突，部署时被判为循环。仓库已删除该文件，Workers 通过 `wrangler.jsonc` 中的 `assets.not_found_handling = "single-page-application"` 使用原生回退。Pages 也使用原生 SPA 回退。Netlify 的同等规则已移到根目录 `netlify.toml`，保留 Netlify 部署支持。

1. 打开 **Workers & Pages → 该 Worker → Settings → Build**，确认仓库为 `bingbinghj/sub-web`，生产分支为 `master`。
2. 保存后发起**最新 `master` 的新构建**。不要仅重试旧提交的部署，也不要手动重新加入 `_redirects`。
3. 保持构建命令 `yarn build` 和部署命令 `npx wrangler@4.171.1 deploy`。Vite 会清空旧输出，新产物不应有 `dist/_redirects`。
4. `yarn build` 会自动运行产物检查；如果后续修改再次带入 `_redirects`，构建会明确报错，阻止发布有问题的产物。上游同步也会保护这项检查。

Wrangler 的 `--dry-run` 只验证本地打包，不能代替 Cloudflare API 的部署验收；以控制台新构建的实际部署结果为准。

## 5. 打开网站并绑定自己的域名

构建与部署成功后，打开 Cloudflare 提供的实际 `workers.dev` 地址。

绑定自己的域名：

1. 打开 **Workers & Pages → 该 Worker → Settings → Domains & Routes（域名和路由）**。
2. 点击 **Add（添加）→ Custom Domain（自定义域名）**。
3. 输入例如 `sub.example.com`，点击 **Add Custom Domain**。该域名需要属于你的 Cloudflare DNS zone。
4. 等待 DNS 和证书状态正常后，使用 HTTPS 打开该域名。

Cloudflare 托管的是订阅转换前端。生成的转换链接仍使用 `https://api.chihui.de/sub?`，默认规则仍来自 `https://raw.githubusercontent.com/bingbinghj/Rule/refs/heads/main/Full.ini`。

## 6. Cloudflare 5 秒盾（可选）

“5 秒盾”通常指 **Under Attack mode**，开启后 Cloudflare 会通过挑战页验证浏览器。实际等待时间和是否需要交互由 Cloudflare 决定；通过验证的浏览器可以在验证有效期内直接访问，不一定每次都显示挑战。

这属于域名 zone 的安全设置，需要在 Cloudflare 控制台配置，不能通过 `wrangler.jsonc` 或上传静态文件自动开启。先按上一节绑定并验证自己的自定义域名。以下 `sub.example.com` 只是占位符，填写时替换为你的前端域名。

### 只给前端入口开启 Under Attack mode

1. 在 Cloudflare 首页选择前端域名所属的 zone，例如 `example.com`。这里进入的是域名设置页面。
2. 在域名 **Overview（概述）→ Quick Actions（快速操作）** 中，保持全站 **Under Attack Mode** 关闭；接下来用规则限定保护范围。
3. 打开 **Rules（规则）→ Overview（概述）→ Create rule（创建规则）→ Configuration Rule（配置规则）**。
4. 为规则填写名称，例如 `sub-web-front`。在 **When incoming requests match** 选择自定义匹配条件，使用 Expression Editor 填写：

```text
(http.host eq "sub.example.com" and http.request.uri.path in {"/" "/index.html"})
```

5. 在 **Then the settings are → I'm Under Attack → Add** 添加设置，把开关切换为 **On**，点击 **Deploy（部署）**。
6. 使用无痕窗口打开前端自定义域名，确认通过验证后页面正常。再检查页面资源、本地规则文件与生成的转换链接能正常访问。

该表达式只匹配前端的 `/` 和 `/index.html` 页面入口，保留 `/assets/`、`/config.js`、`/config/*.ini` 等静态资源的正常访问，也不匹配 `api.chihui.de`。保持转换后端和订阅客户端访问的接口不受这条规则挑战，避免客户端收到 HTML 挑战页。不要同时为整个 zone 开启 Under Attack Mode，否则同 zone 的 API 仍可能受到影响。

这是入口挑战，不是全站访问控制：Workers 的 SPA 回退可能在其他导航路径返回同一个页面。若需要覆盖前端域名的全部路径，可将表达式改为 `(http.host eq "sub.example.com")`；这仍不匹配转换后端，但会覆盖前端托管的规则文件，非浏览器读取这些文件可能遇到挑战，必须先验证实际使用的转换规则与客户端访问。

### 可选：使用 Managed Challenge

也可以创建 WAF 自定义规则：选择同一个 zone，打开 **Security（安全）→ Security rules（安全规则）→ Create rule → Custom rules**，填写上面相同的表达式，把 **Choose action** 设为 **Managed Challenge**，点击 **Deploy**。Cloudflare 推荐在多数 WAF 规则中使用 Managed Challenge，让平台自动选择验证方式。使用这条规则时停用前面的 Under Attack 配置规则，避免重复挑战。

### 默认域名与关闭默认入口

`workers.dev` 和 `pages.dev` 属于 Cloudflare 管理的 zone，你自己的域名规则不能给这些默认地址开启自定义“5 秒盾”。Pages 使用自定义域名时，其 CNAME 还需要设置为 **Proxied（橙云）**，请求才会经过你自己的 zone 安全规则；DNS only 或外部 DNS 不会应用这些 zone 设置。

若希望访问者统一从受保护的自定义域名进入，**先确认自定义域名的 HTTPS、挑战和页面全部正常**，再在仓库 `wrangler.jsonc` 的顶层增加 `"workers_dev": false`，提交到 `master` 并重新部署。控制台也可在 **该 Worker → Settings → Domains & Routes** 的 `workers.dev` 项点击 **Disable**，但必须把这个设置同步到仓库；否则下次 Wrangler 部署可能重新启用默认地址。关闭生产默认入口不会自动关闭所有预览或版本地址。

Pages 可以按官方 Bulk Redirects 教程，将项目的 `pages.dev` 地址重定向到已验证的自定义域名。上面这些防护需要你实际配置并验证；仓库部署成功不会自动开启它们。

## 7. 部署后检查

1. 浏览器标题和页面标题均应显示「订阅转换」。
2. 首次打开应选中「基础模式」。
3. 输入合法订阅地址并点击「生成订阅链接」；结果应使用 `https://api.chihui.de/sub?`，`config` 参数解码后应为上面的 Full.ini 地址。
4. 切换「进阶模式」，后端应显示 `api.chihui.de`，远程配置初始未选择。手动选择其他配置后使用所选配置，清空后恢复 Full.ini。
5. 在手机和电脑上刷新页面，确认页面和资源正常加载。打开 `/config/ACL4SSR.ini` 应可以读取保留的本地规则文件。

如果前端正常打开，但生成链接访问失败，检查转换后端的状态码与 CORS。前端部署成功不代表转换后端的所有请求都已经验证成功。

## 8. 以后自动更新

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
- [Workers 原生 SPA 回退](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/)
- [Pages 原生 SPA 回退](https://developers.cloudflare.com/pages/configuration/serving-pages/#single-page-application-spa-rendering)
- [Workers 自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
- [Pages Git 集成](https://developers.cloudflare.com/pages/get-started/git-integration/)
- [Pages 构建环境与 Yarn 版本设置](https://developers.cloudflare.com/pages/configuration/build-image/)
- [Pages 自定义域名](https://developers.cloudflare.com/pages/configuration/custom-domains/)
- [Under Attack mode 与限定范围](https://developers.cloudflare.com/fundamentals/reference/under-attack-mode/)
- [创建配置规则](https://developers.cloudflare.com/rules/configuration-rules/create-dashboard/)
- [创建 WAF 自定义规则](https://developers.cloudflare.com/waf/custom-rules/create-dashboard/)
- [挑战页与 API 兼容性](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/)
- [workers.dev 默认域名与禁用设置](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [将 pages.dev 重定向到自定义域名](https://developers.cloudflare.com/pages/how-to/redirect-to-custom-domain/)
