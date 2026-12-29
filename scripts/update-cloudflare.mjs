import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const upstream = "hyphy-void/Parcel";
const remote = `https://github.com/${upstream}.git`;
// First template with encrypted shares and password + TOTP by default.
const minimum = "21fd09fa53d312ef0cedba7f31a33af7f71dd169";
const paths = [
  "cloudflare/v3",
  "cloudflare/package.json",
  "cloudflare/package-lock.json",
  "web",
  ":(exclude)web/embed.go",
  "package.json",
  "scripts/build-v3.sh",
  "scripts/prepare-worker-build.mjs",
  "scripts/deploy-template.mjs",
  "scripts/deploy-production.mjs",
];

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

export async function updateSource(channel, request = fetch) {
  if (channel === "main") return "refs/heads/main";
  if (!["auto", "stable"].includes(channel))
    throw new Error("Unknown channel.");
  const url = `https://api.github.com/repos/${upstream}/releases`;
  const response = await request(`${url}/latest`);
  if (response.status === 404) {
    if (channel === "stable") return null;
    // Only take development code when GitHub confirms there is no stable release.
    const list = await request(`${url}?per_page=100`);
    if (!list.ok || list.headers.get("link")?.includes('rel="next"'))
      throw new Error("Cannot verify release history.");
    const releases = await list.json();
    if (
      !Array.isArray(releases) ||
      releases.some((r) => !r.draft && !r.prerelease)
    )
      throw new Error("Cannot verify release history.");
    return "refs/heads/main";
  }
  if (!response.ok)
    throw new Error(`Release lookup failed: HTTP ${response.status}`);
  const { tag_name: tag, draft, prerelease } = await response.json();
  if (
    draft !== false ||
    prerelease !== false ||
    !/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag)
  )
    throw new Error("Expected a published vX.Y.Z release.");
  return `refs/tags/${tag}`;
}

// Deploy buttons can create an unrelated Git history. Compare tracked content
// with complete upstream snapshots, never merge unrelated histories or reset.
export function plan(cwd, main, target, floor = minimum) {
  const run = (...args) => git(cwd, ...args);
  if (run("status", "--porcelain")) throw new Error("Use a clean checkout.");
  const history = run("rev-list", "--first-parent", main).split("\n");
  const end = history.indexOf(floor);
  const index = history.indexOf(target);
  if (end < 0 || index < 0 || index > end)
    throw new Error("Target is outside supported Parcel main history.");
  const base = history
    .slice(0, end + 1)
    .find((sha) => !run("diff", "--name-only", "HEAD", sha, "--", ...paths));
  if (!base)
    throw new Error(
      "Custom files or unsupported template. Review the upstream diff manually. No files replaced.",
    );
  if (!run("diff", "--name-only", base, target, "--", ...paths))
    return { message: "Parcel is up to date." };
  if (history.indexOf(base) < index)
    return { message: "Already ahead of this release. No downgrade." };
  if (run("diff", "--name-only", base, target, "--", "wrangler.json"))
    throw new Error(
      "Upstream Wrangler settings changed. Review bindings manually.",
    );
  if (
    run(
      "diff",
      "--no-renames",
      "--diff-filter=a",
      "--name-only",
      base,
      target,
      "--",
      "cloudflare/v3/migrations",
    )
  )
    throw new Error("Existing migration changed. Manual review required.");
  const changes = run("diff", "--stat", base, target, "--", ...paths);
  return { base, target, message: `Parcel ${base} -> ${target}\n${changes}` };
}

export function stage(cwd, { base, target }) {
  // Index only. Do not run incoming code in the job with repository write access.
  const patch = execFileSync(
    "git",
    ["diff", "--binary", "--no-renames", base, target, "--", ...paths],
    { cwd, maxBuffer: 32 * 1024 * 1024 },
  );
  execFileSync("git", ["apply", "--cached", "--whitespace=nowarn", "-"], {
    cwd,
    input: patch,
  });
  if (git(cwd, "diff", "--cached", "--name-only", target, "--", ...paths))
    throw new Error("Staged files differ from the requested snapshot.");
}

async function update(channel, mode) {
  if (
    !["auto", "main", "stable"].includes(channel) ||
    (mode && mode !== "--apply")
  )
    throw new Error(
      "Usage: node scripts/update-cloudflare.mjs auto|main|stable [--apply]",
    );
  const cwd = process.cwd();
  function report(text) {
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        "    " + text.replaceAll("\n", "\n    ") + "\n",
      );
  }
  const source = await updateSource(channel);
  if (!source)
    return report(
      "No published release yet. No changes. Choose main manually to preview development code.",
    );
  function fetchCommit(ref) {
    git(cwd, "fetch", "--no-tags", "--quiet", remote, ref);
    return git(cwd, "rev-parse", "FETCH_HEAD^{commit}");
  }
  const main = fetchCommit("refs/heads/main");
  const target = source === "refs/heads/main" ? main : fetchCommit(source);
  report(`Source: ${source} (${target})`);
  if (process.env.EXPECTED_COMMIT && process.env.EXPECTED_COMMIT !== target)
    throw new Error(
      "Source differs from preview. Preview again before applying.",
    );
  const result = plan(cwd, main, target);
  report(result.message);
  if (!result.target || mode !== "--apply") return;
  stage(cwd, result);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `commit=${target}\n`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  update(...process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
