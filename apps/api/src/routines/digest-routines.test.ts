import { describe, expect, it } from "vitest";
import { assertDigestOwnership, validateDigestDefinition } from "./digest-routines.js";

const sources = ["api_ghl_ops.php?action=health", "api_metrics.php?action=summary&days=7"];

describe("digest ownership", () => {
  const actor = { userId: "user-a", spaceId: "space-a" };
  it("allows matching space, bot owner and user binding", () => {
    expect(() => assertDigestOwnership(actor, actor, "user-a")).not.toThrow();
  });
  it("rejects cross-user and cross-space bot or user bindings", () => {
    expect(() => assertDigestOwnership(actor, { ...actor, userId: "user-b" }, "user-a")).toThrow();
    expect(() => assertDigestOwnership(actor, { ...actor, spaceId: "space-b" }, "user-a")).toThrow();
    expect(() => assertDigestOwnership(actor, actor, "user-b")).toThrow();
  });
});

describe("validateDigestDefinition", () => {
  it("accepts a scheduled read-only digest with the requested timezone and sources", () => {
    expect(() => validateDigestDefinition("0 8 * * *", "America/Los_Angeles", sources)).not.toThrow();
  });

  it("rejects malformed cron, timezone and write or unknown sources", () => {
    expect(() => validateDigestDefinition("not cron", "America/Los_Angeles", sources)).toThrow();
    expect(() => validateDigestDefinition("0 8 * * *", "Not/A_Timezone", sources)).toThrow();
    expect(() => validateDigestDefinition("0 8 * * *", "America/Los_Angeles", ["POST api_ghl_ops.php?action=write"])).toThrow();
  });
});
