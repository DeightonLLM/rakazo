CREATE TABLE "board_metric_cards" (
  "id" TEXT NOT NULL,
  "boardId" TEXT NOT NULL,
  "spaceId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "sourceEndpoint" TEXT NOT NULL,
  "jsonPath" TEXT NOT NULL,
  "windowDays" INTEGER,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "board_metric_cards_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "board_metric_cards_boardId_key_key" ON "board_metric_cards"("boardId", "key");
CREATE INDEX "board_metric_cards_spaceId_boardId_sortOrder_idx" ON "board_metric_cards"("spaceId", "boardId", "sortOrder");
ALTER TABLE "board_metric_cards" ADD CONSTRAINT "board_metric_cards_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "board_metric_cards" ADD CONSTRAINT "board_metric_cards_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
