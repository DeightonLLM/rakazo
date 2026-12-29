#!/usr/bin/env node
import process from "node:process";
import { URL } from "node:url";

const revision = process.env.RAKAZO_GIT_SHA ?? "";
const source = process.env.RAKAZO_GIT_SOURCE ?? "";

const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(64);
};

if (!/^[0-9a-f]{40}$|^[0-9a-f]{64}$/i.test(revision)) {
  fail("rakazo-compose-override: expected a full checked-out Git revision");
}

let parsedSource;
try {
  parsedSource = new URL(source);
} catch {
  fail("rakazo-compose-override: source must be a valid repository URL");
}

if (!["https:", "http:", "ssh:"].includes(parsedSource.protocol)) {
  fail("rakazo-compose-override: source URL scheme is not supported");
}
if (parsedSource.username || parsedSource.password || parsedSource.search || parsedSource.hash) {
  fail("rakazo-compose-override: source URL must not contain credentials, query, or fragment");
}

const yaml = (value) => JSON.stringify(value);
const lines = ["services:"];
for (const service of ["web", "api", "worker"]) {
  lines.push(
    `  ${service}:`,
    "    build:",
    "      args:",
    `        GIT_SHA: ${yaml(revision)}`,
    `        GIT_SOURCE: ${yaml(source)}`,
    "    labels:",
    `      org.opencontainers.image.revision: ${yaml(revision)}`,
    `      org.opencontainers.image.source: ${yaml(source)}`,
  );
}

process.stdout.write(`${lines.join("\n")}\n`);
