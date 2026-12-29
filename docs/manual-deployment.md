# Parcel

## 手动部署

[返回中文版 README](../README.md) · [English](#manual-deployment)

准备一个已开通 Workers、D1 和 R2 的 Cloudflare 账户，以及用于本机初始化的 Node.js 24 与 Bash。Windows 可使用 Git Bash 或 WSL。

**手动部署**

[中文图文教程](https://parcelwiki.pages.dev/zh)提供完整的控制台操作步骤，配套[配置工具](https://parcelwiki.pages.dev/zh#config)可生成运行时变量与 R2 CORS 策略。

### 1. 创建应用

[![部署到 Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fhyphy-void%2FParcel)

使用 Node **24**、仓库根目录 `/`、构建命令 `npm run build` 和部署命令 `npm run deploy`。部署过程会应用 D1 迁移；首次配置期间保持 **`ACTIVE=false`**。

### 2. 配置访问地址与存储

通过[配置工具](https://parcelwiki.pages.dev/zh#config)填写 `PUBLIC_URL`、R2 地址与桶名，并将生成的 CORS 策略应用到私有桶。保持 **`ADMIN_AUTH=totp`**，使用管理员密码与认证器动态码登录。

保存以下长期 Worker Secrets：

| Secret | 用途与要求 |
| --- | --- |
| `SESSION_SECRET` | 独立生成的 64 位十六进制随机值，后续部署保持不变。 |
| `R2_ACCESS_KEY_ID` | 限定到应用所用存储桶的 R2 S3 Access Key ID。 |
| `R2_SECRET_ACCESS_KEY` | 与 Access Key ID 配套的 R2 S3 Secret，凭据需具备 Object Read & Write 权限。 |

### 3. 初始化管理员

在本机生成临时初始化令牌：

```bash
git clone https://github.com/hyphy-void/Parcel.git
cd Parcel
npm run admin:setup-token
```

将 Git 忽略文件 `.parcel-v3/admin-setup-token.txt` 的内容保存为临时 Worker Secret `ADMIN_SETUP_TOKEN`。打开应用的 `/login` 页面，设置至少 12 位管理员密码，扫码或手动绑定认证器，再输入六位 TOTP 动态码确认。

### 4. 保存恢复码，启用分享

单独保存**八个恢复码**，然后移除 `ADMIN_SETUP_TOKEN`。在新窗口验证密码与 TOTP 登录后，将 **`ACTIVE=true`** 并部署，完成加密上传、解密下载与撤销分享测试。维护状态允许管理员初始化与登录，文件传输在激活后开放。

模板默认应用存储配额为 **9 GB**，单文件上限为 **8 GiB**。这两项属于应用配置；Cloudflare 账户额度与账单另行计算。

也可按[部署文档](v3-deployment.md)准备本机配置后，运行 `npm run deploy:bootstrap -- --config .parcel-v3/deploy.json`。先在维护状态完成管理员绑定，再加 `--activate` 部署激活。

### 更新已有实例

已完成配置并验证自定义域名的正式 Worker，按[更新说明](v3-deployment.md)准备 `PARCEL_WORKER_BUILD_CONFIG` 后执行：

```bash
npm run build:production
npm run deploy:production
```

部署会先应用未完成的 D1 迁移，再发布 Worker，保留现有运行时变量、长期 Secrets 与管理员绑定。为恢复准备兼容的 Worker 版本，以及配套的 D1/R2 备份。

从旧版未加密部署升级时，请用原文件重新上传，生成新的加密分享。现有迁移不会自动加密或清空旧对象。加密分享需要兼容的 Worker，独立 Go 应用不能提供这类文件的下载。

---

## Manual deployment

[Back to the English README](../README.en.md) · [简体中文](#手动部署)

You need a Cloudflare account with Workers, D1, and R2 enabled, plus Node.js 24 and Bash for the local setup commands. On Windows, use Git Bash or WSL.

**Manual deployment**

The [illustrated guide](https://parcelwiki.pages.dev/) walks through every dashboard step and includes a [configuration generator](https://parcelwiki.pages.dev/#config) for runtime variables and R2 CORS.

### 1. Create the application

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fhyphy-void%2FParcel)

Use Node **24**, repository root `/`, build command `npm run build`, and deploy command `npm run deploy`. The deployment applies D1 migrations. Keep **`ACTIVE=false`** during setup.

### 2. Connect your storage and URL

Use the [configuration generator](https://parcelwiki.pages.dev/#config) to set `PUBLIC_URL`, the R2 endpoint, and bucket name. Apply its CORS policy to the private bucket. Keep **`ADMIN_AUTH=totp`** for administrator password + authenticator login.

Save these long-lived Worker Secrets:

| Secret | Value |
| --- | --- |
| `SESSION_SECRET` | An independent random 64-character hexadecimal value. Preserve it across deployments. |
| `R2_ACCESS_KEY_ID` | An R2 S3 credential scoped to the application's bucket. |
| `R2_SECRET_ACCESS_KEY` | The matching R2 S3 secret, with Object Read & Write access. |

### 3. Enroll the administrator

Generate a temporary setup token locally:

```bash
git clone https://github.com/hyphy-void/Parcel.git
cd Parcel
npm run admin:setup-token
```

Copy the contents of the ignored `.parcel-v3/admin-setup-token.txt` file into a temporary Worker Secret named `ADMIN_SETUP_TOKEN`. Open `/login`, set an administrator password of at least 12 characters, and enroll your authenticator by QR code or manual entry. Confirm with a six-digit TOTP code.

### 4. Save recovery codes and activate

Store the **eight recovery codes** separately, then remove `ADMIN_SETUP_TOKEN`. Verify password + TOTP login in a new window. Set **`ACTIVE=true`**, deploy, and test an encrypted upload, a decrypted download, and revocation. Maintenance mode permits administrator enrollment and login while file transfers remain disabled.

The template defaults to a **9 GB application storage quota** and an **8 GiB per-file limit**. These are application settings; Cloudflare account allowances and billing are separate.

Prefer the CLI? Follow the [deployment reference](v3-deployment.md) to prepare a local configuration, then use `npm run deploy:bootstrap -- --config .parcel-v3/deploy.json`. Complete administrator enrollment in maintenance mode before deploying with `--activate`.

### Updating an existing instance

For a configured production Worker with a verified custom domain, use the production commands after preparing `PARCEL_WORKER_BUILD_CONFIG` as described in the [update instructions](v3-deployment.md):

```bash
npm run build:production
npm run deploy:production
```

The deployment applies pending D1 migrations before publishing the Worker and retains existing runtime variables, long-lived Secrets, and administrator enrollment. Keep compatible Worker versions and D1/R2 backups for recovery.

Upgrading from an older, unencrypted deployment? Reupload original files to create encrypted shares. Existing migrations do not encrypt or erase old objects. Encrypted shares require a compatible Worker and cannot be served by the independent Go application.
