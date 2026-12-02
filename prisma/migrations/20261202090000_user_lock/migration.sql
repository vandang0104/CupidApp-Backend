-- Admin khoa tai khoan (02/12/2026): locked_at khac null = bi khoa.
ALTER TABLE "users" ADD COLUMN "locked_at" TIMESTAMP(3),
ADD COLUMN "locked_reason" TEXT;
