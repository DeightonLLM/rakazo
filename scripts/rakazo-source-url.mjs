#!/usr/bin/env node
import { readFileSync } from "node:fs";
import process from "node:process";
import { URL } from "node:url";

const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(64);
};

const raw = readFileSync(0, "utf8").trim();
if (!raw) fail("rakazo source URL: remote URL is empty");

let normalized;
const scp = raw.match(/^[^/@]+@([^/:]+):(.+)$/);
if (scp) {
  normalized = `https://${scp[1]}/${scp[2]}`;
} else {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    fail("rakazo source URL: remote URL is invalid");
  }
  if (!["https:", "http:", "ssh:"].includes(parsed.protocol)) {
    fail("rakazo source URL: remote URL scheme is unsupported");
  }
  if (parsed.search || parsed.hash) {
    fail("rakazo source URL: remote query and fragment are not accepted");
  }
  parsed.username = "";
  parsed.password = "";
  normalized = parsed.toString();
}

let safe;
try {
  safe = new URL(normalized);
} catch {
  fail("rakazo source URL: sanitized remote URL is invalid");
}
if (safe.username || safe.password || safe.search || safe.hash) {
  fail("rakazo source URL: sanitized remote URL still contains private URL fields");
}
process.stdout.write(`${safe.toString()}\n`);
