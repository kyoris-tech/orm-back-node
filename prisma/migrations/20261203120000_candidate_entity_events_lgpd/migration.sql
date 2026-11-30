-- CreateEnum
CREATE TYPE "CandidateEventType" AS ENUM ('ADDED', 'STAGE_CHANGED');

-- CreateTable
CREATE TABLE "Candidate" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "fullName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "consentGivenAt" TIMESTAMP(3),
    "consentVersion" TEXT,
    "consentSource" TEXT,
    "deletionTokenHash" TEXT,
    "anonymizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Candidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SelectionProcessCandidateEvent" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "selectionProcessId" TEXT NOT NULL,
    "type" "CandidateEventType" NOT NULL,
    "fromStage" "CandidateStage",
    "toStage" "CandidateStage",
    "performedByUserId" TEXT,
    "performedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SelectionProcessCandidateEvent_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Resume" ADD COLUMN     "candidateId" TEXT;

-- AlterTable
ALTER TABLE "AuditLog" ALTER COLUMN "performedByUserId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "SelectionProcess" ADD COLUMN     "hireOutcomeUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "stayed30Days" BOOLEAN,
ADD COLUMN     "stayed60Days" BOOLEAN,
ADD COLUMN     "stayed90Days" BOOLEAN;

-- CreateIndex
CREATE INDEX "Candidate_deletionTokenHash_idx" ON "Candidate"("deletionTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_companyId_email_key" ON "Candidate"("companyId", "email");

-- CreateIndex
CREATE INDEX "SelectionProcessCandidateEvent_entryId_createdAt_idx" ON "SelectionProcessCandidateEvent"("entryId", "createdAt");

-- CreateIndex
CREATE INDEX "SelectionProcessCandidateEvent_selectionProcessId_idx" ON "SelectionProcessCandidateEvent"("selectionProcessId");

-- AddForeignKey
ALTER TABLE "Candidate" ADD CONSTRAINT "Candidate_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Resume" ADD CONSTRAINT "Resume_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SelectionProcessCandidateEvent" ADD CONSTRAINT "SelectionProcessCandidateEvent_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "SelectionProcessCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill 1/3: one candidate per (company, e-mail). The most recent resume provides the name.
-- A temporary column carries the new id so resumes can be linked without ambiguity.
ALTER TABLE "Resume" ADD COLUMN "_newCandidateId" TEXT;

CREATE TEMP TABLE "_email_candidates" AS
SELECT "companyId", lower(trim("email")) AS "email", gen_random_uuid()::text AS "id"
FROM "Resume"
WHERE "email" IS NOT NULL AND trim("email") <> ''
GROUP BY "companyId", lower(trim("email"));

UPDATE "Resume" AS r
SET "_newCandidateId" = g."id"
FROM "_email_candidates" AS g
WHERE r."email" IS NOT NULL AND trim(r."email") <> ''
  AND r."companyId" = g."companyId" AND lower(trim(r."email")) = g."email";

DROP TABLE "_email_candidates";

-- Backfill 2/3: resumes without e-mail become one candidate each.
UPDATE "Resume" SET "_newCandidateId" = gen_random_uuid()::text WHERE "_newCandidateId" IS NULL;

INSERT INTO "Candidate" ("id", "companyId", "fullName", "email", "phone", "createdAt", "updatedAt")
SELECT
    r."_newCandidateId",
    max(r."companyId"),
    (array_agg(r."fullName" ORDER BY r."createdAt" DESC))[1],
    NULLIF(max(lower(trim(r."email"))), ''),
    NULL,
    min(r."createdAt"),
    now()
FROM "Resume" AS r
GROUP BY r."_newCandidateId";

UPDATE "Resume" SET "candidateId" = "_newCandidateId";
ALTER TABLE "Resume" DROP COLUMN "_newCandidateId";

-- Backfill 3/3: every existing candidate entry gets its ADDED event at the original date.
INSERT INTO "SelectionProcessCandidateEvent" ("id", "entryId", "selectionProcessId", "type", "toStage", "createdAt")
SELECT gen_random_uuid()::text, c."id", c."selectionProcessId", 'ADDED', 'SCREENING', c."addedAt"
FROM "SelectionProcessCandidate" AS c;
