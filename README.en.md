<h1 align="center">Parcel</h1>

<p align="center"><strong>Upload. Share. Disappear.</strong></p>
<p align="center">End-to-end encrypted file sharing on your own Cloudflare account.<br>Encrypt in the browser. Share a link. Let expired files clean themselves up.</p>

<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong></p>

<p align="center">
  <a href="https://github.com/hyphy-void/Parcel/actions/workflows/ci.yml"><img src="https://github.com/hyphy-void/Parcel/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <a href="docs/e2ee-protocol.md"><img src="https://img.shields.io/badge/encryption-AES--256--GCM-2ea44f" alt="Encryption: AES-256-GCM"></a>
</p>

<p align="center">
  <a href="#agent-deploy"><strong>🚀 Deploy with an agent</strong></a> ·
  <a href="docs/e2ee-protocol.md">Encryption protocol</a>
</p>

---

Send a large file, hand over a link, and decide how long it stays available. Parcel gives you a temporary file drop with browser-side encryption, resumable transfers, and automatic cleanup—all running in your own Cloudflare account.

The sender's browser encrypts the file before it leaves the device. Private R2 stores ciphertext. The recipient's browser decrypts and saves it locally. File keys and original filenames stay inside an encrypted envelope that the server cannot unlock.

## Architecture

![Parcel architecture: browsers encrypt and decrypt locally, private R2 stores ciphertext, and Workers + D1 authorizes access.](docs/images/architecture.webp)

## In action

### Create a share

Choose a file and set its expiry, download limit, and optional password before uploading.

![Create a share: choose a file and configure expiry, download limits, and password protection.](docs/images/new-share-en.png)

### Manage your shares

Check storage usage and share history, open share details, and revoke access when needed.

![My shares: storage quota, share history, download slots used, and share status.](docs/images/my-shares-en.png)

## Why Parcel?

- **Encrypt before upload.** Each file gets a random 256-bit key. AES-256-GCM authenticates every chunk; a full-file SHA-256 check verifies the saved content.
- **Share with an expiry date.** Set a share password, choose a lifetime, and cap download admissions—or allow unlimited downloads. Revoke a share whenever you need to.
- **Pick up where you left off.** Resume uploads after reselecting and verifying the original file. Downloads reuse complete cached chunks after a refresh.
- **Move large files in chunks.** Streaming encryption and saving keep memory use bounded. The default per-file limit is **8 GiB**, configurable for your deployment.
- **Keep administration protected.** Administrator password + TOTP, QR or manual authenticator enrollment, and eight recovery codes. Share passwords are managed separately.
- **Run it in your account.** Workers serves the UI and API, D1 tracks state, and private R2 stores encrypted files. Scheduled cleanup reclaims storage after shares expire, are revoked, or reach their download limit.

## From file to link

1. **Upload.** Sign in, select a file, and choose its password, expiry, and download limit. Parcel hashes the file, encrypts it in chunks, and uploads the ciphertext directly to R2.
2. **Share.** Copy the complete link, including `#k=…`. Send the optional password separately.
3. **Receive.** The recipient opens the link, enters the password if needed, and receives encrypted chunks. Once reception finishes, **Save decrypted file** verifies, decrypts, and streams the file to disk.
4. **Manage.** Revoke access or change the password from your dashboard. Password changes rewrap the key envelope without uploading the file again; the managing browser needs the local share key or an imported backup.

> **Keep the full link and back up your share keys.** Export an encrypted key backup before clearing site data or switching devices. Administrator login cannot recover missing file keys.

## How it works

Files are encrypted in **16 MiB chunks**. Filenames, media types, modification times, plaintext hashes, and file keys are sealed in an authenticated metadata envelope. The `#k=…` fragment carries random link material; URL fragments are not sent with HTTP requests, and Parcel keeps it out of its API calls. An optional password adds Argon2id-based protection to the envelope.

The service can see file sizes, share IDs, access rules, download counts, and request metadata. Encryption relies on the page code you load, your browser, and your device. For the format, key derivation, trust boundaries, and test coverage, read the [encryption protocol](docs/e2ee-protocol.md).

<a id="agent-deploy"></a>

## 🚀 Get started in two minutes and let your agent deploy Parcel

Once Workers, D1, and R2 are enabled on your Cloudflare account, open an agent with terminal access in the repository root and paste the prompt below. Your agent will show you the deployment plan and wait for your approval.

```text
Follow the first-time CLI deployment instructions in docs/v3-deployment.md to deploy Parcel.
Check for Node.js 24 and Bash, then run the deployment with --plan first, show me the target account, Worker, D1 database, and private R2 bucket, and wait for my approval before deploying.
Keep ACTIVE=false while I configure credentials locally, set my password, enroll in TOTP, and save my recovery codes.
Keep secrets out of chat and Git.
Once I confirm I can sign in, remove the temporary ADMIN_SETUP_TOKEN, activate the service, and verify upload, download, and share revocation.
```

You can install [Cloudflare’s official plugin or skills](https://github.com/cloudflare/skills). [Cloudflare MCP](https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/) supports account authorization. Configure `CLOUDFLARE_API_TOKEN` locally for the deployment script.

[Manual deployment and updates](docs/manual-deployment.md#manual-deployment)

## Know before you send

| Topic | What to expect |
| --- | --- |
| **Local disk space** | Receiving stages ciphertext in browser storage before saving the decrypted file. Allow roughly twice the file size, plus headroom. Browser quotas, private browsing, and available disk space affect capacity. Keep the page open while saving. |
| **Transfer recovery** | Keep site data to retain upload keys and cached download chunks. Upload recovery also requires the original file; expired sessions or evicted browser data may require a new transfer. |
| **Download limits** | Counts track admitted transfers, rather than successful saves or unique people. Retries, resumes, and URL renewals within the same valid session do not consume another admission. Interrupted transfers do not refund one. |
| **Revocation and expiry** | Stop new download admissions. Previously issued URLs remain usable until they expire; files, keys, and ciphertext already obtained cannot be recalled. Cleanup waits for outstanding access before deleting objects. |
| **Key backups** | Export local share keys as encrypted JSON with a separate 12–256 UTF-8-byte passphrase. Keep the backup and passphrase secure; losing all usable keys, full links, and backups makes server-side recovery impossible. |

## Development

The Cloudflare deployment uses React + TypeScript, Workers, D1, and private R2. From the repository root, with Node.js 24 and Bash:

```bash
npm run build
npm run test:crypto
npm run test:v3
npm --prefix cloudflare run test:browser:v3
PARCEL_LOGIN_WEB_DIR="$PWD/dist/v3-web" node --test web/tests/login-response.mjs
npm run test:e2ee:https
```

Browser tests require installed Playwright browsers. The real HTTPS suite runs on Linux and needs OpenSSL and NSS `certutil`; see [test prerequisites and optional large-file acceptance](docs/e2ee-protocol.md#acceptance). Verify R2 CORS, signed requests, and transfers on your deployed instance as well.

The repository also retains an independent Go/SQLite application using its earlier protocol. Its build and test instructions are in the [operations guide](docs/operations.md); the Cloudflare deployment's TOTP and file encryption features apply to the Worker application described here.

## Documentation

| Start here | What's inside |
| --- | --- |
| [Deployment reference](docs/v3-deployment.md) | Secrets, CORS, administrator recovery, updates, and backups. |
| [Encryption protocol](docs/e2ee-protocol.md) | File format, key derivation, trust model, and acceptance tests. |
| [Acceptance status](docs/v3-plan.md) | Verified behavior and the scope of each check. |
| [Security policy](SECURITY.md) | How to report vulnerabilities privately. |

## Contributing

Issues and pull requests are welcome. Describe the behavior you want to change, include relevant validation, and add screenshots for UI changes. Keep credentials, full share links, private files, and database snapshots out of public reports.

## License

[MIT](LICENSE). Deploy it, adapt it, make it yours.
