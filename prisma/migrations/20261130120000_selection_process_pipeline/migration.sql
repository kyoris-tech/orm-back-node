-- CreateEnum
CREATE TYPE "CandidateStage" AS ENUM ('SCREENING', 'INTERVIEW', 'TEST', 'OFFER', 'HIRED', 'REJECTED');

-- AlterTable
ALTER TABLE "SelectionProcess" ADD COLUMN     "stages" "CandidateStage"[] DEFAULT ARRAY['SCREENING', 'INTERVIEW', 'TEST', 'OFFER', 'HIRED', 'REJECTED']::"CandidateStage"[];

-- AlterTable
ALTER TABLE "SelectionProcessCandidate" ADD COLUMN     "stage" "CandidateStage" NOT NULL DEFAULT 'SCREENING',
ADD COLUMN     "stageChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "tags" TEXT[],
ADD COLUMN     "rejectionReason" TEXT,
ADD COLUMN     "interviewAt" TIMESTAMP(3),
ADD COLUMN     "interviewLocation" TEXT,
ADD COLUMN     "interviewReminderMinutes" INTEGER;

-- Candidates already chosen in concluded processes are marked as hired.
UPDATE "SelectionProcessCandidate" AS c
SET "stage" = 'HIRED'
FROM "SelectionProcess" AS p
WHERE c."selectionProcessId" = p."id" AND p."selectedResumeId" = c."resumeId";
