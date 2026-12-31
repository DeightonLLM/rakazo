CREATE TABLE "routine_digest_definitions" (
  "id" TEXT NOT NULL,
  "spaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "botId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "schedule" TEXT NOT NULL,
  "timezone" TEXT NOT NULL,
  "sources" TEXT[] NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "routine_digest_definitions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "routine_digest_definitions_spaceId_userId_idx" ON "routine_digest_definitions"("spaceId", "userId");
CREATE INDEX "routine_digest_definitions_botId_idx" ON "routine_digest_definitions"("botId");
ALTER TABLE "routine_digest_definitions" ADD CONSTRAINT "routine_digest_definitions_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "routine_digest_definitions" ADD CONSTRAINT "routine_digest_definitions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "routine_digest_definitions" ADD CONSTRAINT "routine_digest_definitions_botId_fkey" FOREIGN KEY ("botId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;
