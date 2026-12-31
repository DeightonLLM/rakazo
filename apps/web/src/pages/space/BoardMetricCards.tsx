import { Trans } from "@lingui/react/macro";
import type { BoardMetricCardState } from "@rakazo/contracts";

function displayValue(value: unknown): string {
  if (typeof value === "number") return new Intl.NumberFormat().format(value);
  if (typeof value === "string" || typeof value === "boolean") return String(value);
  return JSON.stringify(value) ?? String(value);
}

export function BoardMetricCards({
  cards,
  loading,
  error,
}: {
  cards: BoardMetricCardState[];
  loading: boolean;
  error: string;
}) {
  return (
    <section aria-label="Board Room KPIs" className="mb-4">
      {loading ? (
        <p role="status" className="text-body text-muted-foreground">
          <Trans>Loading metrics…</Trans>
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mb-2 text-body text-destructive">
          {error}
        </p>
      ) : null}
      {cards.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => {
            const unavailable = card.status === "not_yet_instrumented" || card.value === null;
            return (
              <article key={card.id} className="min-w-0 rounded-md border bg-card p-3">
                <h2 className="truncate text-label text-muted-foreground">{card.title}</h2>
                <p className="mt-1 text-heading2 font-semibold">
                  {unavailable ? <Trans>Not yet instrumented</Trans> : displayValue(card.value)}
                </p>
                <p className="mt-1 truncate text-label text-muted-foreground">
                  window {card.windowDays === null ? "—" : `${card.windowDays}d`} · as of{" "}
                  {card.as_of ?? "—"} · {card.source} · n={card.n ?? "—"} ·{" "}
                  {unavailable ? "Not yet instrumented" : "Instrumented"}
                </p>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
