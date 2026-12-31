import type { SecretStore } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";

const ENDPOINT_PRESETS = [
  { match: /^api_metrics\.php(?:\?|$)/, id: "core-distro-metrics", origin: "https://data.core-distro.com" },
  { match: /^api_ghl_ops\.php(?:\?|$)/, id: "core-distro-ops", origin: "https://data.core-distro.com" },
  { match: /^(?:https?:\/\/)?services\.leadconnectorhq\.com(?:\/|\?|$)/, id: "ghl-leadconnector", origin: "https://services.leadconnectorhq.com" },
] as const;
const REQUEST_TIMEOUT_MS = 30_000;

function hasPresetOperation(config: unknown, presetId: (typeof ENDPOINT_PRESETS)[number]["id"]): boolean {
  const prefix = presetId === "core-distro-metrics"
    ? "core_distro_metrics_"
    : presetId === "core-distro-ops"
      ? "core_distro_ops_"
      : "leadconnector_";
  if (config === null || typeof config !== "object" || !("operations" in config)) return false;
  const operations = config.operations;
  return Array.isArray(operations) && operations.some((operation) =>
    operation !== null && typeof operation === "object" && "id" in operation &&
    typeof operation.id === "string" && operation.id.startsWith(prefix));
}

/** Read-only fetcher for metric-card endpoints backed by an installed connector preset. */
export function createMetricCardFetcher(
  prisma: PrismaClient,
  secrets: SecretStore,
  fetchImpl: typeof fetch = fetch,
): (endpoint: string, spaceId: string, userId: string) => Promise<unknown | null> {
  return async (endpoint, spaceId, userId) => {
    if (!userId) return null;
    const preset = ENDPOINT_PRESETS.find(({ match }) => match.test(endpoint));
    if (!preset) return null;
    try {
      const installs = await prisma.capabilityInstall.findMany({
        where: {
          kind: "api",
          userId,
          source: preset.origin,
          OR: [{ spaceId }, { allSpaces: true }],
        },
        orderBy: { createdAt: "asc" },
      });
      const install = installs.find((candidate) => hasPresetOperation(candidate.config, preset.id));
      if (!install?.secretId) return null;
      const secret = await prisma.secret.findFirst({ where: { id: install.secretId } });
      if (!secret) return null;
      const credential = await secrets.load(secret.ciphertext, secret.id);
      if (!credential) return null;

      const leadConnector = preset.id === "ghl-leadconnector";
      const pathAndQuery = leadConnector
        ? endpoint.replace(/^(?:https?:\/\/)?services\.leadconnectorhq\.com/, "")
        : `/${endpoint.replace(/^\/+/, "")}`;
      const url = new URL(pathAndQuery, preset.origin);
      if (url.origin !== preset.origin || url.username || url.password) return null;
      const response = await fetchImpl(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${credential}`,
          ...(leadConnector ? { Version: "2021-07-28" } : {}),
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      return await response.json();
    } catch {
      return null;
    }
  };
}
