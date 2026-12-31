import { describe, expect, it, vi } from "vitest";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { createMetricCardFetcher } from "./metric-card-fetcher.js";
import { readMetricCard } from "./routes/boards.js";

const endpoint = "api_metrics.php?action=summary&days=30";
const card = {
  id: "card-1",
  boardId: "board-1",
  spaceId: "space-1",
  key: "raw_leads",
  title: "Raw Leads",
  sourceEndpoint: endpoint,
  jsonPath: "supply.raw_leads",
  windowDays: 30,
  sortOrder: 0,
};

function setup(install: unknown = { secretId: "secret-1", config: { operations: [{ id: "core_distro_metrics_summary" }] } }) {
  const findManyInstalls = vi.fn().mockResolvedValue(install ? [install] : []);
  const findFirstSecret = vi.fn().mockResolvedValue({ id: "secret-1", ciphertext: "sealed" });
  const load = vi.fn().mockResolvedValue("fake-credential");
  const prisma = {
    capabilityInstall: { findMany: findManyInstalls },
    secret: { findFirst: findFirstSecret },
  } as unknown as PrismaClient;
  const secrets = { load } as unknown as SecretStore;
  const fetchImpl = vi.fn<typeof fetch>();
  return {
    fetcher: createMetricCardFetcher(prisma, secrets, fetchImpl),
    findManyInstalls,
    findFirstSecret,
    load,
    fetchImpl,
  };
}

describe("createMetricCardFetcher", () => {
  it("returns null when no matching install exists", async () => {
    const fixture = setup(null);
    await expect(fixture.fetcher(endpoint, "space-1", "user-1")).resolves.toBeNull();
    expect(fixture.fetchImpl).not.toHaveBeenCalled();
  });

  it("fetches the fixed source URL with the decrypted bearer and returns JSON", async () => {
    const fixture = setup();
    fixture.fetchImpl.mockResolvedValue(new Response(JSON.stringify({ supply: { raw_leads: 42 } })));
    await expect(fixture.fetcher(endpoint, "space-1", "user-1")).resolves.toEqual({ supply: { raw_leads: 42 } });
    const [url, options] = fixture.fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe("https://data.core-distro.com/api_metrics.php?action=summary&days=30");
    expect(options).toMatchObject({ method: "GET", headers: { Authorization: "Bearer fake-credential" } });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(fixture.findManyInstalls).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ kind: "api", userId: "user-1", source: "https://data.core-distro.com", OR: [{ spaceId: "space-1" }, { allSpaces: true }] }),
    }));
  });

  it("returns null on non-2xx and route state never fabricates zero", async () => {
    const fixture = setup();
    fixture.fetchImpl.mockResolvedValue(new Response("unavailable", { status: 503 }));
    const result = await readMetricCard(card, (value) => fixture.fetcher(value, "space-1", "user-1"));
    expect(result).toMatchObject({ value: null, status: "not_yet_instrumented" });
    expect(result.value).not.toBe(0);
  });

  it("returns null on request timeout or fetch failure", async () => {
    const fixture = setup();
    fixture.fetchImpl.mockRejectedValue(new Error("timeout"));
    const result = await readMetricCard(card, (value) => fixture.fetcher(value, "space-1", "user-1"));
    expect(result).toMatchObject({ value: null, status: "not_yet_instrumented" });
    expect(result.value).not.toBe(0);
  });

  it("adds the LeadConnector Version header", async () => {
    const fixture = setup({ secretId: "secret-1", config: { operations: [{ id: "leadconnector_location" }] } });
    fixture.fetchImpl.mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    await expect(fixture.fetcher("services.leadconnectorhq.com/locations/example", "space-1", "user-1")).resolves.toEqual({ ok: true });
    const [url, options] = fixture.fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe("https://services.leadconnectorhq.com/locations/example");
    expect(options).toMatchObject({ headers: { Authorization: "Bearer fake-credential", Version: "2021-07-28" } });
  });
});
