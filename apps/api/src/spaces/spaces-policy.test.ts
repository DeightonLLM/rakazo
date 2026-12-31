import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { handleRpcError } from "../rpc-errors.js";

const actor = {
  spaceId: "space-current",
  userId: "user-1",
  email: "user@rakazo.test",
  isDeploymentOwner: false,
} satisfies Actor;

function harness(role: string | null) {
  const update = vi.fn(async () => ({}));
  const prisma = {
    spaceMember: {
      findFirst: vi.fn(async () => (role ? { role } : null)),
    },
    space: { update },
  } as unknown as PrismaClient;
  const deps = {
    prisma,
    env: {
      defaultProvider: "fake",
      defaultModel: "fake-model",
      webOrigin: "http://127.0.0.1:5173",
      screenProxySecret: "fake-test-secret",
      sandboxProvider: "fake",
    },
    dataDir: "/tmp/rakazo-space-policy-test",
  } as unknown as RouterDeps;
  const handler = new RPCHandler(createRouter(deps), {
    clientInterceptors: [onError((error, { path }) => handleRpcError(error, path))],
  });
  return { handler, update };
}

async function request(handler: ReturnType<typeof harness>["handler"], input: unknown) {
  const response = await handler.handle(
    new Request("http://127.0.0.1/rpc/spaces/updatePolicy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: input }),
    }),
    { prefix: "/rpc", context: { actor } },
  );
  if (!response.response) throw new Error("no response");
  return response.response;
}

describe("spaces.updatePolicy", () => {
  it("accepts and persists space-scoped read-only reporting policy", async () => {
    const { handler, update } = harness("owner");
    const policy = {
      connectorsAllSpaces: false,
      writeActionsEnabled: false,
      approvalRequiredForWrites: true,
    };
    const response = await request(handler, { spaceId: "space-current", ...policy });
    expect(response.status).toBe(200);
    expect(update).toHaveBeenCalledWith({ where: { id: "space-current" }, data: policy });
  });

  it("rejects non-owners and invalid policy flags", async () => {
    const { handler, update } = harness("member");
    const response = await request(handler, {
      spaceId: "space-current",
      connectorsAllSpaces: false,
      writeActionsEnabled: false,
      approvalRequiredForWrites: true,
    });
    expect(response.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects non-boolean policy values at the contract boundary", async () => {
    const { handler, update } = harness("owner");
    const response = await request(handler, {
      spaceId: "space-current",
      connectorsAllSpaces: "false",
      writeActionsEnabled: false,
      approvalRequiredForWrites: true,
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(update).not.toHaveBeenCalled();
  });
});
