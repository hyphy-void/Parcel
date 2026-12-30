import { test, expect, type Page } from "@playwright/test";
import { createFileContext } from "../src/e2ee";

test.beforeEach(async ({ context }) => {
  await context.route("**/api/v1/auth-config", (route) =>
    route.fulfill({
      json: {
        auth_mode: "totp",
        initialized: true,
        password_protocol: "sha256-v1",
      },
    }),
  );
  await context.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      json: { csrf: "test-csrf", auth_mode: "totp" },
    }),
  );
  await context.route("**/api/v1/admin/status", (route) =>
    route.fulfill({
      json: {
        storage_backend: "local",
        used_bytes: 0,
        reserved_bytes: 0,
        pending_bytes: 0,
        free_bytes: 1e9,
        quota_bytes: 1e9,
        max_file_bytes: 1024,
        default_ttl_seconds: 86400,
        max_ttl_seconds: 604800,
        default_download_limit: 3,
        version: "test",
      },
    }),
  );
  await context.route("**/api/v1/admin/shares?**", (route) =>
    route.fulfill({
      json: { items: [], total: 0, cleaned_count: 2 },
    }),
  );
});

async function english(page: Page) {
  await page
    .getByRole("button", { name: "Switch to English", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("login and download actions fit the first screen in both languages", async ({
  page,
  isMobile,
}) => {
  const name = "Parcel-" + "项目交付资料_".repeat(5) + "Final.pdf";
  const sample = await createFileContext(new File(["sample"], name));
  await page.route("**/api/v1/shares/layout", (route) =>
    route.fulfill({
      json: {
        id: "layout",
        name,
        size: sample.encryption.plain_size,
        encryption: sample.encryption,
        availability: "available",
        expires: Math.floor(Date.now() / 1000) + 86400,
        max_downloads: 3,
        download_count: 0,
      },
    }),
  );
  const sizes = isMobile
    ? [
        [320, 568],
        [390, 844],
      ]
    : [
        [1280, 640],
        [1366, 768],
        [1920, 855],
      ];
  for (const lang of ["zh", "en"]) {
    await page.goto("/login");
    if (lang === "en") await english(page);
    for (const [path, selector] of [
      ["/login", ".auth-card .primary"],
      [`/s/layout#k=${sample.linkSecret}`, ".download-button"],
    ]) {
      if (path !== "/login") await page.goto(path);
      const action = page.locator(selector);
      await expect(action).toBeEnabled();
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await noOverflow(page);
        await expect(action).toBeInViewport({ ratio: 1 });
        if (!isMobile)
          expect(
            await page.evaluate(() => document.documentElement.scrollHeight),
          ).toBe(height);
      }
    }
    const info = page.locator(".encrypted-receive .share-info");
    if (await info.count()) {
      await expect(info.locator("p").first()).toBeHidden();
      await info.locator("summary").click();
      await expect(info.locator("p").first()).toBeVisible();
      await noOverflow(page);
    }
  }
});

test("empty dashboard fits a desktop viewport in both languages", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Mobile layouts scroll naturally");
  await page.route("**/api/v1/admin/status", (route) =>
    route.fulfill({
      json: {
        storage_backend: "r2",
        backend_mode: "serverless",
        r2_used_bytes: 0,
        r2_reserved_bytes: 0,
        r2_available_bytes: 21474836480,
        r2_quota_bytes: 21474836480,
        version: "test",
      },
    }),
  );
  await page.goto("/admin");
  await expect(page.getByText("R2 存储额度")).toBeVisible();
  for (const lang of ["zh", "en"]) {
    if (lang === "en") await english(page);
    await expect(
      page.getByText(lang === "en" ? "No shares yet" : "暂无分享记录"),
    ).toBeVisible();
    for (const [width, height] of [
      [1920, 855],
      [1366, 768],
      [1280, 720],
      [1280, 640],
      [1024, 800],
    ]) {
      await page.setViewportSize({ width, height });
      await noOverflow(page);
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight),
        `${lang} ${width}x${height}`,
      ).toBeLessThanOrEqual(height);
    }
  }
});

test("new share fits desktop screens and keeps expanded rules accessible", async ({
  page,
  isMobile,
}) => {
  await page.goto("/admin/new");
  const protect = page.locator("#protect");
  await expect(protect).toBeEnabled();
  for (const lang of ["zh", "en"]) {
    if (lang === "en") await english(page);
    for (const [width, height] of isMobile
      ? [[390, 844]]
      : [
          [1920, 911],
          [1920, 855],
          [1366, 768],
          [1280, 720],
          [1280, 640],
          [1024, 800],
          [800, 900],
          [768, 900],
        ]) {
      await page.setViewportSize({ width, height });
      await noOverflow(page);
      if (!isMobile) {
        expect
          .soft(
            await page.evaluate(() => document.documentElement.scrollHeight),
            `${lang} ${width}x${height}`,
          )
          .toBeLessThanOrEqual(height);
      }
      await protect.check();
      await noOverflow(page);
      if (height >= 855 && width >= 1280)
        await expect(page.locator("footer")).toBeInViewport({ ratio: 1 });
      await expect(page.locator(".password-field")).toBeVisible();
      await protect.uncheck();
    }
  }
});

test("language persists through reload, navigation, and another tab", async ({
  page,
  context,
}) => {
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "我的分享", exact: true }),
  ).toBeVisible();
  await english(page);
  await expect(
    page.getByRole("heading", { name: "My shares", exact: true }),
  ).toBeVisible();
  await noOverflow(page);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "My shares", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Upload file", exact: true })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "New share" })).toBeVisible();
  await expect(page).toHaveTitle("Parcel · Temporary file sharing");
  const second = await context.newPage();
  await second.goto("/login");
  await expect(
    second.getByLabel("Admin password", { exact: true }),
  ).toBeVisible();
  await expect(second.locator("#admin-code-help")).toHaveCount(0);
  await second.getByRole("button", { name: "切换到中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.getByRole("heading", { name: "新建分享" })).toBeVisible();
  await noOverflow(page);
});

test("switching preserves the selected file, rules, password, and validation", async ({
  page,
}, testInfo) => {
  await page.goto("/admin/new");
  const file = page.getByLabel("选择文件", { exact: true });
  await file.setInputFiles({
    name: "中文文件.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello"),
  });
  await page.getByLabel("下载次数", { exact: true }).fill("1.5");
  await page.getByLabel("密码保护", { exact: true }).check();
  await page.getByLabel("分享密码", { exact: true }).fill("keep-this-password");
  await page
    .getByRole("button", { name: "上传并创建分享", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("1 到 100 之间的整数");
  await english(page);
  await expect(page.getByRole("alert")).toContainText(
    "whole number between 1 and 100",
  );
  await expect(page.getByLabel("Download limit", { exact: true })).toHaveValue(
    "1.5",
  );
  await expect(page.getByLabel("Share password", { exact: true })).toHaveValue(
    "keep-this-password",
  );
  await expect(
    page.getByLabel("Password protection", { exact: true }),
  ).toBeChecked();
  expect(
    await page
      .getByLabel("Choose file", { exact: true })
      .evaluate((input: HTMLInputElement) => input.files?.[0].name),
  ).toBe("中文文件.txt");
  await noOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("upload-english.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "切换到中文", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("1 到 100 之间的整数");
});

test("dynamic size errors and native confirmation use the selected language", async ({
  page,
}) => {
  await page.goto("/admin/new");
  await page.getByLabel("选择文件", { exact: true }).setInputFiles({
    name: "large.txt",
    mimeType: "text/plain",
    buffer: Buffer.alloc(2048),
  });
  await expect(page.getByRole("alert")).toContainText("单文件不能超过");
  await english(page);
  await expect(page.getByRole("alert")).toContainText(
    "A single file cannot exceed",
  );
  await page.getByLabel("Choose file", { exact: true }).setInputFiles({
    name: "resume.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("resume"),
  });
  await page.route("**/api/v1/uploads", (route) =>
    route.fulfill({
      status: 503,
      json: { code: "busy", message: "密码验证繁忙，请稍后重试" },
    }),
  );
  await page
    .getByRole("button", { name: "Upload and create share", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Password verification is busy",
  );
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Cancel this upload?");
    await dialog.dismiss();
  });
  await page
    .getByRole("button", { name: "Cancel this upload", exact: true })
    .click();
});

test("login fields survive switching and blocked storage still permits switching", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Blocked", "SecurityError");
    };
  });
  await page.goto("/login");
  // Switch before focusing a field: memoized artwork must update independently
  // of focus and busy props.
  await english(page);
  await expect(page.locator(".story-title")).toHaveText(
    "Share a file.Leave the rest to us.",
  );
  await expect(page.locator(".story-copy")).toContainText(
    "Expiry takes care of cleanup.",
  );
  await page.getByRole("button", { name: "切换到中文", exact: true }).click();
  await expect(page.locator(".story-title")).toHaveText(
    "分享一份文件，少一份牵挂。",
  );
  await page
    .getByLabel("管理员密码", { exact: true })
    .fill("keep-login-password");
  await english(page);
  await expect(page.getByLabel("Admin password", { exact: true })).toHaveValue(
    "keep-login-password",
  );
  await noOverflow(page);
  await page.getByRole("button", { name: "切换到中文", exact: true }).click();
  await expect(page.getByLabel("管理员密码", { exact: true })).toHaveValue(
    "keep-login-password",
  );
});

test("share status, dated records, cleanup notices, and security settings switch together", async ({
  page,
}) => {
  await page.route("**/api/v1/admin/shares?**", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "language-test",
            name: "original.txt",
            size: 5,
            availability: "expired",
            created: 1699963200,
            download_count: 1,
            max_downloads: 3,
            password_required: false,
          },
        ],
        total: 1,
        cleaned_count: 2,
      },
    }),
  );
  await page.goto("/admin");
  await english(page);
  await expect(page.getByText("Expired", { exact: true })).toBeVisible();
  await expect(page.getByText("Nov 14", { exact: false })).toBeVisible();
  await page
    .getByRole("button", { name: "Clear cleaned-up records", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Clear 2 cleaned-up records?",
  );
  await page.route("**/api/v1/admin/shares/cleaned", (route) =>
    route.fulfill({ json: { removed: 2 } }),
  );
  await page
    .getByRole("button", { name: "Confirm removal", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Removed 2 cleaned-up records.",
  );
  await page.getByRole("button", { name: "切换到中文", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(
    "已清除 2 条已清理记录。",
  );
  await english(page);
  await page.getByRole("link", { name: "Login security", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Replace authenticator", exact: true }),
  ).toBeVisible();
  await noOverflow(page);
});
