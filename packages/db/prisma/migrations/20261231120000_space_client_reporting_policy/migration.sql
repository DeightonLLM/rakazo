ALTER TABLE "spaces"
  ADD COLUMN "connectorsAllSpaces" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "writeActionsEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "approvalRequiredForWrites" BOOLEAN NOT NULL DEFAULT false;
