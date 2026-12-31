import { ORPCError } from "@orpc/server";
import { nextCronDateAcrossStrict } from "@rakazo/core";

const DIGEST_SOURCES = new Set([
  "api_ghl_ops.php?action=health",
  "api_metrics.php?action=summary&days=7",
  "api_metrics.php?action=cohorts&days=30",
  "api_ghl_ops.php?action=agent_dashboard&days=30",
]);

export function assertDigestOwnership(
  actor: { userId: string; spaceId: string },
  bot: { userId: string; spaceId: string },
  userId: string,
): void {
  if (userId !== actor.userId || bot.userId !== actor.userId || bot.spaceId !== actor.spaceId) {
    throw new ORPCError("FORBIDDEN");
  }
}

export function validateDigestDefinition(schedule: string, timezone: string, sources: string[]): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    if (!nextCronDateAcrossStrict([schedule], new Date(), timezone)) throw new Error("invalid schedule");
  } catch {
    throw new ORPCError("BAD_REQUEST", { message: "Enter a valid cron expression and timezone." });
  }
  if (sources.length === 0 || sources.some((source) => !DIGEST_SOURCES.has(source))) {
    throw new ORPCError("BAD_REQUEST", { message: "Digest sources must be approved read-only GET actions." });
  }
}
