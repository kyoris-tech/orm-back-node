-- CreateEnum
CREATE TYPE "JobOpeningVisibility" AS ENUM ('PUBLIC', 'PRIVATE');

-- AlterTable
-- Existing job openings are already listed on the public jobs page, so PUBLIC keeps current behaviour.
ALTER TABLE "JobOpening" ADD COLUMN     "visibility" "JobOpeningVisibility" NOT NULL DEFAULT 'PUBLIC';
