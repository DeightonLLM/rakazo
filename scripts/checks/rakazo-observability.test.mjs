import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readRequired = (relativePath) => {
  const file = path.join(repoRoot, relativePath);
  assert.ok(existsSync(file), `missing requested implementation: ${relativePath}`);
  return readFileSync(file, "utf8");
};

test("Rakazo image records OCI revision and source from build arguments", () => {
  const dockerfile = readRequired("infra/compose/Dockerfile");
  assert.match(dockerfile, /^ARG GIT_SHA\s*$/m);
  assert.match(dockerfile, /^ARG GIT_SOURCE\s*$/m);
  assert.match(dockerfile, /org\.opencontainers\.image\.revision=.*GIT_SHA/);
  assert.match(dockerfile, /org\.opencontainers\.image\.source=.*GIT_SOURCE/);
});

test("generated Compose override records build args and service labels for all three services", () => {
  const renderer = path.join(repoRoot, "scripts/rakazo-compose-override.mjs");
  assert.ok(existsSync(renderer), "missing revision Compose override renderer");
  const result = spawnSync(process.execPath, [renderer], {
    cwd: repoRoot,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      RAKAZO_GIT_SHA: "a".repeat(40),
      RAKAZO_GIT_SOURCE: "https://example.invalid/team/rakazo.git",
    },
  });
  assert.equal(result.status, 0, result.stderr);
  for (const service of ["web", "api", "worker"]) {
    assert.match(result.stdout, new RegExp(`^  ${service}:$`, "m"));
  }
  assert.equal((result.stdout.match(/GIT_SHA:/g) ?? []).length, 3);
  assert.equal((result.stdout.match(/GIT_SOURCE:/g) ?? []).length, 3);
  assert.equal((result.stdout.match(/org\.opencontainers\.image\.revision:/g) ?? []).length, 3);
  assert.equal((result.stdout.match(/org\.opencontainers\.image\.source:/g) ?? []).length, 3);
  assert.match(result.stdout, new RegExp("a".repeat(40)));
  assert.match(result.stdout, /https:\/\/example\.invalid\/team\/rakazo\.git/);
});

test("remote source sanitizer removes userinfo without printing it", () => {
  const sanitizer = path.join(repoRoot, "scripts/rakazo-source-url.mjs");
  assert.ok(existsSync(sanitizer), "missing source URL sanitizer");
  const result = spawnSync(process.execPath, [sanitizer], {
    cwd: repoRoot,
    encoding: "utf8",
    input: "https://user@example.invalid/team/rakazo.git\n",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "https://example.invalid/team/rakazo.git\n");
  assert.doesNotMatch(result.stdout + result.stderr, /user@example/);
});

test("revision renderer rejects a credential-bearing source URL without echoing it", () => {
  const renderer = path.join(repoRoot, "scripts/rakazo-compose-override.mjs");
  const result = spawnSync(process.execPath, [renderer], {
    cwd: repoRoot,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      RAKAZO_GIT_SHA: "b".repeat(40),
      RAKAZO_GIT_SOURCE: "https://user@example.invalid/team/rakazo.git",
    },
  });
  assert.equal(result.status, 64);
  assert.equal(result.stdout, "");
  assert.doesNotMatch(result.stderr, /user@example\.invalid/);
});

test("availability probe checks the public C.O.R.E. page and both local upstreams without leaking bodies", () => {
  const probe = path.join(repoRoot, "scripts/rakazo-availability-probe.sh");
  assert.ok(existsSync(probe), "missing installable Rakazo availability probe");
  const probeText = readFileSync(probe, "utf8");
  assert.match(probeText, /https:\/\/agents\.core-distro\.com\/rakazo\/health/);
  assert.match(probeText, /http:\/\/127\.0\.0\.1:5173\//);
  assert.match(probeText, /http:\/\/127\.0\.0\.1:3100\/health/);
  const scratch = mkdtempSync(path.join(repoRoot, ".rakazo-probe-test-"));
  try {
    const fakeCurl = path.join(scratch, "curl");
    writeFileSync(
      fakeCurl,
      `#!/usr/bin/env bash\nset -euo pipefail\nurl=\"\${@: -1}\"\nif [[ \"\${RAKAZO_FAKE_CURL_FAIL:-}\" == \"\$url\" ]]; then exit 7; fi\nif [[ \" \$* \" == *' --write-out '* ]]; then\n  case \"\$url\" in *:5173/*) printf '200\\ttext/html' ;; *) printf '200\\tapplication/json' ;; esac\nelse\n  case \"\$url\" in *agents.core-distro.com/*) printf '%s' '<title>C.O.R.E.</title>' ;; *) printf '%s' 'ok' ;; esac\nfi\n`,
      { mode: 0o755 },
    );
    chmodSync(fakeCurl, 0o755);
    const baseEnv = {
      PATH: process.env.PATH,
      RAKAZO_PROBE_CURL: fakeCurl,
      RAKAZO_PROBE_PUBLIC_URL: "https://agents.core-distro.com/",
      RAKAZO_PROBE_WEB_URL: "http://127.0.0.1:5173/",
      RAKAZO_PROBE_API_URL: "http://127.0.0.1:3100/health",
    };
    const good = spawnSync("bash", [probe], { cwd: repoRoot, encoding: "utf8", env: baseEnv });
    assert.equal(good.status, 0, good.stderr);
    assert.match(good.stdout, /PASS/);
    assert.doesNotMatch(good.stdout, /<title>|body=/i);

    const bad = spawnSync("bash", [probe], {
      cwd: repoRoot,
      encoding: "utf8",
      env: { ...baseEnv, RAKAZO_FAKE_CURL_FAIL: baseEnv.RAKAZO_PROBE_API_URL },
    });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /api-upstream/);
    assert.doesNotMatch(bad.stderr, /<title>|response body/i);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("one-command installer stages only the probe and timer units without touching the host", () => {
  const installer = path.join(repoRoot, "scripts/install-rakazo-availability-probe.sh");
  assert.ok(existsSync(installer), "missing one-command probe installer");
  const scratch = mkdtempSync(path.join(repoRoot, ".rakazo-install-test-"));
  try {
    const result = spawnSync("bash", [installer], {
      cwd: repoRoot,
      encoding: "utf8",
      env: { PATH: process.env.PATH, RAKAZO_INSTALL_ROOT: scratch, RAKAZO_INSTALL_TEST: "1" },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(path.join(scratch, "usr/local/libexec/rakazo-availability-probe")));
    assert.ok(existsSync(path.join(scratch, "etc/systemd/system/rakazo-availability-probe.service")));
    assert.ok(existsSync(path.join(scratch, "etc/systemd/system/rakazo-availability-probe.timer")));
    const timer = readFileSync(path.join(repoRoot, "infra/monitoring/rakazo-availability-probe.timer"), "utf8");
    const service = readFileSync(path.join(repoRoot, "infra/monitoring/rakazo-availability-probe.service"), "utf8");
    assert.match(timer, /OnUnitActiveSec=1min/);
    assert.match(service, /TimeoutStartSec=55s/);
    assert.match(result.stdout, /staged/i);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("one-command revision proof checks all three image labels against a clean source revision", () => {
  const proof = readRequired("scripts/verify-rakazo-image-revision.sh");
  assert.match(proof, /git rev-parse --verify HEAD/);
  assert.match(proof, /docker image inspect/);
  for (const image of ["rakazo-web:latest", "rakazo-api:latest", "rakazo-worker:latest"]) {
    assert.ok(proof.includes(image), `proof command omits ${image}`);
  }
  assert.match(proof, /org\.opencontainers\.image\.revision/);
  assert.match(proof, /org\.opencontainers\.image\.source/);
});

test("build helper derives the commit/source and refuses a dirty checkout before Docker runs", () => {
  const buildHelper = path.join(repoRoot, "scripts/build-rakazo-images-with-revision.sh");
  const buildText = readRequired("scripts/build-rakazo-images-with-revision.sh");
  assert.match(buildText, /git rev-parse --verify HEAD/);
  assert.match(buildText, /docker compose --env-file \.env/);
  assert.match(buildText, /rakazo-source-url\.mjs/);
  assert.match(buildText, /docker-compose\.rakazo-hostpi\.override\.yml/);
  assert.match(buildText, /docker-compose\.rakazo-ollama\.override\.yml/);
  assert.ok(existsSync(buildHelper), "missing revision-stamped build helper");
  const result = spawnSync("bash", [buildHelper], { cwd: repoRoot, encoding: "utf8", env: { PATH: process.env.PATH } });
  assert.equal(result.status, 64);
  assert.match(result.stderr, /dirty|uncommitted/i);
  assert.doesNotMatch(result.stdout + result.stderr, /POSTGRES_APP_PASSWORD|SCREEN_PROXY_SECRET/);
});
