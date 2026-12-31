import { ORPCError } from "@orpc/server";
import { commentTicket, createTicket, updateTicket } from "@rakazo/adapters";
import { parseTicketRef } from "@rakazo/contracts";
import { escapeSearchWildcards } from "@rakazo/core";
import type { Board as BoardRow, Prisma, PrismaClient } from "@rakazo/db";
import type { BoardMetricCardState } from "@rakazo/contracts";
import {
  ensureBoard,
  findTicket,
  IsolationError,
  listBoards,
  listTicketComments,
  toBoardDto,
  toTicketCommentDto,
  toTicketDto,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";
import { HEARTBEAT, withHeartbeats } from "./shared.js";

export type MetricCardFetcher = (endpoint: string) => Promise<unknown>;

export const EXECUTIVE_BOARD_CARDS = [
  { key: "raw_leads", title: "Raw Leads", sourceEndpoint: "api_metrics.php?action=summary&days=30", jsonPath: "supply.raw_leads", windowDays: 30, sortOrder: 0 },
  { key: "contactable_leads", title: "Contactable Leads", sourceEndpoint: "api_metrics.php?action=summary&days=30", jsonPath: "supply.contactable_leads", windowDays: 30, sortOrder: 1 },
  { key: "delivery_rate", title: "Delivery Rate %", sourceEndpoint: "api_metrics.php?action=health&days=7", jsonPath: "deliverability.delivery_rate", windowDays: 7, sortOrder: 2 },
  { key: "hard_bounce_rate", title: "Hard Bounce Rate %", sourceEndpoint: "api_metrics.php?action=health&days=7", jsonPath: "deliverability.hard_bounce_rate", windowDays: 7, sortOrder: 3 },
  { key: "drip_heartbeat_status", title: "Drip Heartbeat Status", sourceEndpoint: "api_ghl_ops.php?action=health", jsonPath: "paused", windowDays: null, sortOrder: 4 },
  { key: "active_pipeline", title: "Active Pipeline", sourceEndpoint: "api_ghl_ops.php?action=agent_dashboard&days=30", jsonPath: "metrics.active_pipeline", windowDays: 30, sortOrder: 5 },
  { key: "verified_contacted", title: "Verified Contacted", sourceEndpoint: "api_ghl_ops.php?action=agent_dashboard&days=30", jsonPath: "metrics.contacted", windowDays: 30, sortOrder: 6 },
  { key: "closed_won", title: "Closed Won", sourceEndpoint: "api_ghl_ops.php?action=agent_dashboard&days=30", jsonPath: "metrics.closed_won", windowDays: 30, sortOrder: 7 },
  { key: "compliance_blocks", title: "Compliance Blocks", sourceEndpoint: "api_ghl_ops.php?action=agent_dashboard&days=30", jsonPath: "metrics.compliance_blocks", windowDays: 30, sortOrder: 8 },
] as const;

type StoredMetricCard = {
  id: string;
  boardId: string;
  spaceId: string;
  key: string;
  title: string;
  sourceEndpoint: string;
  jsonPath: string;
  windowDays: number | null;
  sortOrder: number;
};

export function boardMetricCardDefinitions(
  boardId: string,
  spaceId: string,
  stored: StoredMetricCard[],
): StoredMetricCard[] {
  const storedByKey = new Map(stored.map((card) => [card.key, card]));
  const standardKeys = new Set<string>(EXECUTIVE_BOARD_CARDS.map((card) => card.key));
  const standard = EXECUTIVE_BOARD_CARDS.map(
    (definition): StoredMetricCard =>
      storedByKey.get(definition.key) ?? {
        ...definition,
        id: `default-${definition.key}`,
        boardId,
        spaceId,
      },
  );
  return [...standard, ...stored.filter((card) => !standardKeys.has(card.key))];
}

function pathValue(source: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (value === null || typeof value !== "object") return undefined;
    return (value as Record<string, unknown>)[key];
  }, source);
}

export async function readMetricCard(
  card: { key: string; title: string; sourceEndpoint: string; jsonPath: string; windowDays: number | null; sortOrder: number; id: string; boardId: string; spaceId: string },
  fetcher: MetricCardFetcher,
): Promise<BoardMetricCardState> {
  const base = { ...card, n: null, window_days: card.windowDays, as_of: null, source: card.sourceEndpoint };
  if (!card.sourceEndpoint || !card.jsonPath) {
    return { ...base, value: null, status: "not_yet_instrumented" };
  }
  try {
    const payload = await fetcher(card.sourceEndpoint);
    const value = pathValue(payload, card.jsonPath);
    if (value === undefined || value === null) {
      return { ...base, value: null, status: "not_yet_instrumented" };
    }
    const record = payload !== null && typeof payload === "object" ? payload as Record<string, unknown> : {};
    return { ...base, value, n: typeof record.n === "number" ? record.n : null, as_of: typeof record.as_of === "string" ? record.as_of : null, status: "ok" };
  } catch {
    return { ...base, value: null, status: "not_yet_instrumented" };
  }
}

async function resolveSpaceBoard(
  prisma: PrismaClient,
  spaceId: string,
  boardId?: string,
): Promise<BoardRow> {
  const board = await ensureBoard(prisma, spaceId);
  if (boardId === undefined || boardId === board.id) return board;
  const found = await prisma.board.findFirst({ where: { id: boardId, spaceId } });
  if (!found) throw new ORPCError("BAD_REQUEST", { message: "Unknown board." });
  return found;
}

export function boardsRoutes(ctx: RouterContext) {
  const { deps, repos, boardEnabled, ticketDeps } = ctx;
  return {
    boards: {
      list: boardEnabled.boards.list.handler(async ({ context }) => {
        await ensureBoard(deps.prisma, context.actor.spaceId);
        const rows = await listBoards(deps.prisma, context.actor.spaceId);
        return rows.map(toBoardDto);
      }),
      get: boardEnabled.boards.get.handler(async ({ context }) => {
        const board = await ensureBoard(deps.prisma, context.actor.spaceId);
        return toBoardDto(board);
      }),
      rename: boardEnabled.boards.rename.handler(async ({ context, input }) => {
        const board = await ensureBoard(deps.prisma, context.actor.spaceId);
        const nextPrefix = input.ticketPrefix?.toUpperCase();
        const changesPrefix = nextPrefix !== undefined && nextPrefix !== board.ticketPrefix;
        if (changesPrefix) {
          const tickets = await deps.prisma.ticket.count({
            where: { boardId: board.id, spaceId: context.actor.spaceId },
          });
          if (tickets > 0) {
            throw new ORPCError("BAD_REQUEST", {
              message: "Cannot change the ticket prefix once tickets exist.",
            });
          }
        }
        // Only a changed prefix is written: replaying a case-only value could
        // restore a prefix that a concurrent rename already replaced.
        const data = {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(changesPrefix ? { ticketPrefix: nextPrefix } : {}),
        };
        let row: BoardRow;
        if (changesPrefix) {
          // The write itself must still require an empty board: createTicket
          // commits its first insert after this count ran, so only this check
          // stops the prefix from retroactively changing existing ticket refs.
          // nextNumber closes the lock-wait gap: createTicket's transaction
          // increments this same row, and Postgres rechecks a scalar predicate
          // against the committed row, while the tickets subquery can keep its
          // pre-wait snapshot and miss the inserted ticket.
          const [updated] = await deps.prisma.board.updateManyAndReturn({
            where: {
              id: board.id,
              spaceId: context.actor.spaceId,
              nextNumber: board.nextNumber,
              tickets: { none: {} },
            },
            data,
          });
          if (!updated) {
            throw new ORPCError("BAD_REQUEST", {
              message: "Cannot change the ticket prefix once tickets exist.",
            });
          }
          row = updated;
        } else {
          row = await deps.prisma.board.update({ where: { id: board.id }, data });
        }
        return toBoardDto(row);
      }),
      subscribe: boardEnabled.boards.subscribe.handler(async function* ({ context }) {
        const spaceId = context.actor.spaceId;
        // Board signals are transient, so a heartbeat stands in for liveness and
        // gives the client a periodic catch-up reload if a push was missed.
        const events = withHeartbeats(context, (signal) =>
          deps.boardEvents.follow(spaceId, signal),
        );
        for await (const next of events) {
          yield next === HEARTBEAT ? { spaceId, createdAt: new Date().toISOString() } : next;
        }
      }),
    },
    metricCards: {
      list: boardEnabled.metricCards.list.handler(async ({ context, input }) => {
        const board = await resolveSpaceBoard(deps.prisma, context.actor.spaceId, input.boardId);
        const storedCards = await deps.prisma.boardMetricCard.findMany({
          where: { boardId: board.id, spaceId: context.actor.spaceId },
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        });
        const cards = boardMetricCardDefinitions(board.id, context.actor.spaceId, storedCards);
        const fetcher: MetricCardFetcher = (endpoint) => {
          if (!deps.metricCardFetcher) throw new Error("Source is not provisioned");
          return deps.metricCardFetcher(endpoint, context.actor.spaceId, context.actor.userId);
        };
        return Promise.all(cards.map((card) => readMetricCard(card, fetcher)));
      }),
      create: boardEnabled.metricCards.create.handler(async ({ context, input }) => {
        const board = await resolveSpaceBoard(deps.prisma, context.actor.spaceId, input.boardId);
        return deps.prisma.boardMetricCard.create({
          data: {
            boardId: board.id,
            spaceId: context.actor.spaceId,
            key: input.key,
            title: input.title,
            sourceEndpoint: input.sourceEndpoint,
            jsonPath: input.jsonPath,
            windowDays: input.windowDays ?? null,
            sortOrder: input.sortOrder ?? 0,
          },
        });
      }),
    },
    tickets: {
      list: boardEnabled.tickets.list.handler(async ({ context, input }) => {
        const board = await resolveSpaceBoard(deps.prisma, context.actor.spaceId, input.boardId);
        const q = input.q?.trim();
        // The database side has to match the text the user typed: a `%` or `_`
        // would otherwise widen the match, and a `\` would swallow the
        // character after it.
        const likeQ = q ? escapeSearchWildcards(q) : q;
        const where: Prisma.TicketWhereInput = {
          spaceId: context.actor.spaceId,
          boardId: board.id,
          ...(input.status ? { status: input.status } : {}),
          ...(input.assigneeBotId ? { assigneeBotId: input.assigneeBotId } : {}),
          ...(q
            ? {
                OR: [
                  { title: { contains: likeQ, mode: "insensitive" } },
                  { description: { contains: likeQ, mode: "insensitive" } },
                ],
              }
            : {}),
        };
        const rows = await deps.prisma.ticket.findMany({
          where,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        });
        return { tickets: rows.map((row) => toTicketDto(row, board.ticketPrefix)) };
      }),
      get: boardEnabled.tickets.get.handler(async ({ context, input }) => {
        const board = await ensureBoard(deps.prisma, context.actor.spaceId);
        const row = await findTicket(deps.prisma, context.actor.spaceId, board, input);
        if (!row) {
          if (input.ref && !parseTicketRef(input.ref, board.ticketPrefix)) {
            throw new ORPCError("BAD_REQUEST", { message: "Invalid ticket reference." });
          }
          throw new IsolationError();
        }
        return toTicketDto(row, board.ticketPrefix);
      }),
      create: boardEnabled.tickets.create.handler(async ({ context, input }) => {
        await resolveSpaceBoard(deps.prisma, context.actor.spaceId, input.boardId);
        await repos.getBot(context.actor, input.assigneeBotId);
        const result = await createTicket(ticketDeps, {
          ...input,
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          ownerBotId: input.assigneeBotId,
        });
        if ("error" in result) throw new ORPCError("BAD_REQUEST", { message: result.error });
        return result.ticket;
      }),
      update: boardEnabled.tickets.update.handler(async ({ context, input }) => {
        if (input.assigneeBotId) await repos.getBot(context.actor, input.assigneeBotId);
        const result = await updateTicket(ticketDeps, {
          ...input,
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          ownerBotId: input.assigneeBotId,
        });
        if ("error" in result) throw new ORPCError("BAD_REQUEST", { message: result.error });
        return result.ticket;
      }),
      move: boardEnabled.tickets.move.handler(async ({ context, input }) => {
        const result = await updateTicket(ticketDeps, {
          ...input,
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
        });
        if ("error" in result) throw new ORPCError("BAD_REQUEST", { message: result.error });
        return result.ticket;
      }),
      comment: boardEnabled.tickets.comment.handler(async ({ context, input }) => {
        const result = await commentTicket(ticketDeps, {
          id: input.ticketId,
          body: input.body,
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
        });
        if ("error" in result) throw new ORPCError("BAD_REQUEST", { message: result.error });
        return result.comment;
      }),
      comments: boardEnabled.tickets.comments.handler(async ({ context, input }) => {
        const board = await ensureBoard(deps.prisma, context.actor.spaceId);
        const ticket = await deps.prisma.ticket.findFirst({
          where: { id: input.ticketId, spaceId: context.actor.spaceId, boardId: board.id },
        });
        if (!ticket) throw new IsolationError();
        const rows = await listTicketComments(deps.prisma, context.actor.spaceId, ticket.id);
        return rows.map(toTicketCommentDto);
      }),
    },
  };
}
