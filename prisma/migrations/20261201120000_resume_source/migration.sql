-- CreateEnum
CREATE TYPE "ResumeSource" AS ENUM ('IMPORT', 'PUBLIC_LINK', 'WHATSAPP');

-- AlterTable
-- Existing resumes cannot be told apart retroactively, so they are all counted as IMPORT.
ALTER TABLE "Resume" ADD COLUMN     "source" "ResumeSource" NOT NULL DEFAULT 'IMPORT';
