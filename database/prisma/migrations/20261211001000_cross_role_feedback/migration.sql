DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FeedbackRoleGroup') THEN
    CREATE TYPE "FeedbackRoleGroup" AS ENUM (
      'ADMIN',
      'COMMITTEE',
      'CLERK',
      'FINANCE',
      'AUDITOR',
      'STUDENT',
      'DONOR'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "feedback_threads" (
  "id" UUID NOT NULL,
  "reference" TEXT NOT NULL,
  "senderUserId" UUID NOT NULL,
  "senderRoleGroup" "FeedbackRoleGroup" NOT NULL,
  "recipientRoleGroup" "FeedbackRoleGroup" NOT NULL,
  "recipientUserId" UUID,
  "subject" TEXT NOT NULL,
  "pagePath" TEXT,
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastMessageByUserId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "feedback_threads_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "feedback_threads_reference_key"
  ON "feedback_threads"("reference");
CREATE INDEX IF NOT EXISTS "feedback_threads_senderUserId_lastMessageAt_idx"
  ON "feedback_threads"("senderUserId", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "feedback_threads_recipientRoleGroup_lastMessageAt_idx"
  ON "feedback_threads"("recipientRoleGroup", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "feedback_threads_recipientUserId_lastMessageAt_idx"
  ON "feedback_threads"("recipientUserId", "lastMessageAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_threads_senderUserId_fkey') THEN
    ALTER TABLE "feedback_threads"
      ADD CONSTRAINT "feedback_threads_senderUserId_fkey"
      FOREIGN KEY ("senderUserId") REFERENCES "users"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_threads_recipientUserId_fkey') THEN
    ALTER TABLE "feedback_threads"
      ADD CONSTRAINT "feedback_threads_recipientUserId_fkey"
      FOREIGN KEY ("recipientUserId") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "feedback_messages" (
  "id" UUID NOT NULL,
  "threadId" UUID NOT NULL,
  "authorUserId" UUID NOT NULL,
  "authorRoleGroup" "FeedbackRoleGroup" NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "feedback_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "feedback_messages_threadId_createdAt_idx"
  ON "feedback_messages"("threadId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_messages_threadId_fkey') THEN
    ALTER TABLE "feedback_messages"
      ADD CONSTRAINT "feedback_messages_threadId_fkey"
      FOREIGN KEY ("threadId") REFERENCES "feedback_threads"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_messages_authorUserId_fkey') THEN
    ALTER TABLE "feedback_messages"
      ADD CONSTRAINT "feedback_messages_authorUserId_fkey"
      FOREIGN KEY ("authorUserId") REFERENCES "users"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "feedback_thread_reads" (
  "threadId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "lastReadAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "feedback_thread_reads_pkey" PRIMARY KEY ("threadId", "userId")
);

CREATE INDEX IF NOT EXISTS "feedback_thread_reads_userId_lastReadAt_idx"
  ON "feedback_thread_reads"("userId", "lastReadAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_thread_reads_threadId_fkey') THEN
    ALTER TABLE "feedback_thread_reads"
      ADD CONSTRAINT "feedback_thread_reads_threadId_fkey"
      FOREIGN KEY ("threadId") REFERENCES "feedback_threads"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_thread_reads_userId_fkey') THEN
    ALTER TABLE "feedback_thread_reads"
      ADD CONSTRAINT "feedback_thread_reads_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
