-- AlterTable
-- Optional access code (bcrypt hash) for PRIVATE job openings. NULL keeps the current behaviour (link only).
ALTER TABLE "JobOpening" ADD COLUMN     "accessCodeHash" TEXT;
