import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { updateSource, plan, stage } from "../update-cloudflare.mjs";

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "parcel-update-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.com");
  git("config", "core.autocrlf", "false");
  const save = (files) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, name)), { recursive: true });
      writeFileSync(join(cwd, name), text);
    }
    git("add", ".");
    git("commit", "--no-gpg-sign", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  };
  const initial = {
    "web/src/app.ts": "old",
    "cloudflare/v3/migrations/0001.sql": "original",
    "wrangler.json": "template",
  };
  const floor = save(initial);
  const release = save({
    "web/src/app.ts": "stable",
    "cloudflare/v3/migrations/0002.sql": "new",
    ".github/workflows/example.yml": "upstream",
    "docs/example.md": "upstream",
  });
  const main = save({ "web/src/app.ts": "development" });
  git("switch", "-q", "--orphan", "customer");
  save({
    ...initial,
    "wrangler.json": "my-db",
    ".github/workflows/example.yml": "custom",
  });
  return { cwd, git, save, floor, main, release };
}

test("preview and stage a stable release in an independent template copy", (t) => {
  const { cwd, git, floor, main, release } = fixture(t);
  const result = plan(cwd, main, release, floor);
  assert.equal(result.base, floor);
  assert.equal(git("status", "--porcelain"), "");
  stage(cwd, result);
  assert.equal(
    git("diff", "--cached", "--name-only"),
    "cloudflare/v3/migrations/0002.sql\nweb/src/app.ts",
  );
  assert.equal(git("show", ":web/src/app.ts"), "stable");
  assert.equal(git("show", ":wrangler.json"), "my-db");
  assert.equal(git("show", ":.github/workflows/example.yml"), "custom");
  git("commit", "--no-gpg-sign", "-qm", "update");
  git("restore", ".");
  assert.match(plan(cwd, main, release, floor).message, /up to date/);
  assert.equal(plan(cwd, main, main, floor).target, main);
  assert.match(plan(cwd, main, floor, floor).message, /No downgrade/);
});

test("reject dirty worktrees, local customizations and unrelated targets", (t) => {
  const { cwd, git, save, floor, main } = fixture(t);
  assert.throws(
    () => plan(cwd, main, git("rev-parse", "HEAD"), floor),
    /outside/,
  );
  writeFileSync(join(cwd, "web/src/app.ts"), "editing");
  assert.throws(() => plan(cwd, main, main, floor), /clean checkout/);
  save({ "web/src/app.ts": "my changes" });
  assert.throws(() => plan(cwd, main, main, floor), /Custom files/);
  assert.equal(git("status", "--porcelain"), "");
});

test("do not overwrite Wrangler changes or rewrite applied migrations", (t) => {
  const { cwd, git, save, floor } = fixture(t);
  git("checkout", "-q", "main");
  const rewritten = save({ "cloudflare/v3/migrations/0001.sql": "changed" });
  const config = save({ "wrangler.json": "new binding" });
  git("checkout", "-q", "customer");
  assert.throws(() => plan(cwd, config, rewritten, floor), /migration changed/);
  assert.throws(() => plan(cwd, config, config, floor), /Wrangler/);
});

test("auto follows main until a stable version is published", async () => {
  const missing = () => new Response(null, { status: 404 });
  const beforeRelease = (url) =>
    url.endsWith("/latest") ? missing() : Response.json([{ prerelease: true }]);
  assert.equal(await updateSource("auto", beforeRelease), "refs/heads/main");
  assert.equal(await updateSource("main", missing), "refs/heads/main");
  await assert.rejects(updateSource("auto", missing), /verify/);
  await assert.rejects(
    updateSource("auto", () => new Response(null, { status: 503 })),
    /503/,
  );
  await assert.rejects(
    updateSource("auto", (url) =>
      url.endsWith("/latest")
        ? missing()
        : Response.json([{ draft: false, prerelease: false }]),
    ),
    /verify/,
  );
  const published = () =>
    Response.json({ tag_name: "v1.0.0", draft: false, prerelease: false });
  assert.equal(await updateSource("auto", published), "refs/tags/v1.0.0");
});

test("stable never falls back to main, drafts, prereleases or arbitrary refs", async () => {
  const release = (fields) => () =>
    Response.json({
      tag_name: "v1.2.3",
      draft: false,
      prerelease: false,
      ...fields,
    });
  assert.equal(await updateSource("stable", release()), "refs/tags/v1.2.3");
  assert.equal(
    await updateSource("stable", () => new Response(null, { status: 404 })),
    null,
  );
  await assert.rejects(
    updateSource("stable", () => new Response(null, { status: 403 })),
    /403/,
  );
  for (const fields of [
    { draft: true },
    { prerelease: true },
    { tag_name: "main" },
    { tag_name: "v1.2.3-beta" },
  ])
    await assert.rejects(updateSource("stable", release(fields)), /published/);
});
