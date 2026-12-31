import { describe, expect, it } from "vitest";
import { boardMetricCardDefinitions, EXECUTIVE_BOARD_CARDS, readMetricCard } from "./boards.js";

const card = (jsonPath: string) => ({
  id: "card-1", boardId: "board-1", spaceId: "space-1", key: "sample", title: "Sample",
  sourceEndpoint: "https://metrics.example.test/api", jsonPath, windowDays: 30, sortOrder: 0,
});

describe("board metric cards", () => {
  it("returns all nine default cards for a space before any cards are configured", () => {
    const result = boardMetricCardDefinitions("board-1", "space-1", []);
    expect(result).toHaveLength(9);
    expect(result.map((item) => item.key)).toEqual(EXECUTIVE_BOARD_CARDS.map((item) => item.key));
    expect(result.every((item) => item.boardId === "board-1" && item.spaceId === "space-1")).toBe(
      true,
    );
  });

  it("ships the nine executive card definitions without credentials", () => {
    expect(EXECUTIVE_BOARD_CARDS).toHaveLength(9);
    expect(EXECUTIVE_BOARD_CARDS.map((item) => item.jsonPath)).toEqual([
      "supply.raw_leads", "supply.contactable_leads", "deliverability.delivery_rate",
      "deliverability.hard_bounce_rate", "paused", "metrics.active_pipeline",
      "metrics.contacted", "metrics.closed_won", "metrics.compliance_blocks",
    ]);
  });

  it.each([
    ["supply.raw_leads", { supply: { raw_leads: 12 } }, 12],
    ["supply.contactable_leads", { supply: { contactable_leads: 10 } }, 10],
    ["deliverability.delivery_rate", { deliverability: { delivery_rate: 98.2 } }, 98.2],
    ["deliverability.hard_bounce_rate", { deliverability: { hard_bounce_rate: 1.8 } }, 1.8],
    ["paused", { paused: false }, false],
    ["metrics.active_pipeline", { metrics: { active_pipeline: 5 } }, 5],
    ["metrics.contacted", { metrics: { contacted: 4 } }, 4],
    ["metrics.closed_won", { metrics: { closed_won: 2 } }, 2],
    ["metrics.compliance_blocks", { metrics: { compliance_blocks: 0 } }, 0],
  ])("extracts %s, including explicit zero", async (path, payload, expected) => {
    const result = await readMetricCard(card(path), async () => payload);
    expect(result.value).toBe(expected);
    expect(result.status).toBe("ok");
  });

  it("returns null, never a fabricated zero, when source is unavailable", async () => {
    const result = await readMetricCard(card("metrics.active_pipeline"), async () => {
      throw new Error("not provisioned");
    });
    expect(result).toMatchObject({ value: null, status: "not_yet_instrumented", n: null });
  });

  it("returns null when the json path is absent", async () => {
    const result = await readMetricCard(card("metrics.missing"), async () => ({ metrics: {} }));
    expect(result).toMatchObject({ value: null, status: "not_yet_instrumented" });
  });
});
