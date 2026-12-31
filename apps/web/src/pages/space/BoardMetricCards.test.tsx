// @vitest-environment jsdom

import type { BoardMetricCardState } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: string }) => children,
}));

import { BoardMetricCards } from "./BoardMetricCards";

function card(overrides: Partial<BoardMetricCardState>): BoardMetricCardState {
  return {
    id: "metric-1",
    boardId: "board-1",
    spaceId: "space-1",
    key: "metric",
    title: "Raw Leads",
    sourceEndpoint: "metrics/summary",
    jsonPath: "supply.raw_leads",
    windowDays: 30,
    sortOrder: 0,
    value: 1_248_818,
    n: 1,
    as_of: "2026-12-31T00:00:00Z",
    source: "metrics/summary",
    status: "ok",
    ...overrides,
  };
}

async function render(element: ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return {
    container,
    async cleanup() {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    },
  };
}

it("renders measured and uninstrumented cards without inventing zero", async () => {
  const page = await render(
    <BoardMetricCards
      loading={false}
      error=""
      cards={[
        card({}),
        card({
          id: "metric-2",
          title: "Drip Heartbeat Status",
          windowDays: null,
          value: null,
          n: null,
          as_of: null,
          status: "not_yet_instrumented",
        }),
        ...Array.from({ length: 7 }, (_, index) =>
          card({ id: `metric-${index + 3}`, title: `Metric ${index + 3}` }),
        ),
      ]}
    />,
  );
  try {
    expect(page.container.querySelectorAll("article")).toHaveLength(9);
    expect(page.container.textContent).toContain("Raw Leads");
    expect(page.container.textContent).toContain("1,248,818");
    expect(page.container.textContent).toContain("window 30d");
    expect(page.container.textContent).toContain("metrics/summary");
    expect(page.container.textContent).toContain("n=1");
    expect(page.container.textContent).toContain("2026-12-31T00:00:00Z");
    const unavailable = Array.from(page.container.querySelectorAll("article")).find((item) =>
      item.textContent?.includes("Drip Heartbeat Status"),
    );
    expect(unavailable?.textContent).toContain("Not yet instrumented");
    expect(unavailable?.textContent).not.toContain("0");
  } finally {
    await page.cleanup();
  }
});

it("shows loading and error states", async () => {
  const loading = await render(<BoardMetricCards cards={[]} loading error="" />);
  try {
    expect(loading.container.querySelector('[role="status"]')?.textContent).toContain(
      "Loading metrics…",
    );
  } finally {
    await loading.cleanup();
  }
  const failed = await render(
    <BoardMetricCards cards={[]} loading={false} error="Could not load" />,
  );
  try {
    expect(failed.container.querySelector('[role="alert"]')?.textContent).toBe("Could not load");
  } finally {
    await failed.cleanup();
  }
});
