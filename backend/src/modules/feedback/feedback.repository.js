'use strict';

import { prisma } from '@charitychain/database';

const userSelect = { id: true, name: true, email: true };

const threadInclude = {
  sender: { select: userSelect },
  recipientUser: { select: userSelect },
  messages: {
    orderBy: { createdAt: 'asc' },
    include: { author: { select: userSelect } }
  },
  reads: true
};

function buildAccessWhere({ userId, userGroups, box = 'all' }) {
  const inboxOr = [
    { recipientUserId: userId },
    {
      AND: [
        { recipientUserId: null },
        { recipientRoleGroup: { in: userGroups } },
        { senderUserId: { not: userId } }
      ]
    }
  ];

  if (box === 'sent') {
    return { senderUserId: userId };
  }
  if (box === 'inbox') {
    return { OR: inboxOr };
  }
  return {
    OR: [{ senderUserId: userId }, ...inboxOr]
  };
}

export function createFeedbackRepository(database = prisma) {
  return {
    async listForUser({ userId, userGroups, box = 'all', page = 1, pageSize = 25 }) {
      const where = buildAccessWhere({ userId, userGroups, box });
      const [items, total] = await database.$transaction([
        database.feedbackThread.findMany({
          where,
          include: {
            sender: { select: userSelect },
            recipientUser: { select: userSelect },
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { author: { select: userSelect } }
            },
            _count: { select: { messages: true } },
            reads: { where: { userId } }
          },
          orderBy: { lastMessageAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize
        }),
        database.feedbackThread.count({ where })
      ]);
      return { items, total };
    },

    async listAccessibleForUnread({ userId, userGroups }) {
      const where = buildAccessWhere({ userId, userGroups, box: 'all' });
      return database.feedbackThread.findMany({
        where: {
          AND: [where, { lastMessageByUserId: { not: userId } }]
        },
        select: {
          id: true,
          lastMessageAt: true,
          lastMessageByUserId: true,
          reads: { where: { userId }, select: { lastReadAt: true } }
        }
      });
    },

    findThreadById(threadId) {
      return database.feedbackThread.findUnique({
        where: { id: threadId },
        include: threadInclude
      });
    },

    async createThread({
      reference,
      senderUserId,
      senderRoleGroup,
      recipientRoleGroup,
      recipientUserId = null,
      subject,
      pagePath = null,
      body,
      now = new Date()
    }) {
      return database.$transaction(async (tx) => {
        const thread = await tx.feedbackThread.create({
          data: {
            reference,
            senderUserId,
            senderRoleGroup,
            recipientRoleGroup,
            recipientUserId,
            subject,
            pagePath,
            lastMessageAt: now,
            lastMessageByUserId: senderUserId,
            messages: {
              create: {
                authorUserId: senderUserId,
                authorRoleGroup: senderRoleGroup,
                body
              }
            },
            reads: {
              create: {
                userId: senderUserId,
                lastReadAt: now
              }
            }
          },
          include: threadInclude
        });
        return thread;
      });
    },

    async addReply({ threadId, authorUserId, authorRoleGroup, body, now = new Date() }) {
      return database.$transaction(async (tx) => {
        await tx.feedbackMessage.create({
          data: {
            threadId,
            authorUserId,
            authorRoleGroup,
            body
          }
        });
        await tx.feedbackThread.update({
          where: { id: threadId },
          data: {
            lastMessageAt: now,
            lastMessageByUserId: authorUserId
          }
        });
        await tx.feedbackThreadRead.upsert({
          where: { threadId_userId: { threadId, userId: authorUserId } },
          update: { lastReadAt: now },
          create: { threadId, userId: authorUserId, lastReadAt: now }
        });
        return tx.feedbackThread.findUniqueOrThrow({
          where: { id: threadId },
          include: threadInclude
        });
      });
    },

    async markRead({ threadId, userId, now = new Date() }) {
      return database.feedbackThreadRead.upsert({
        where: { threadId_userId: { threadId, userId } },
        update: { lastReadAt: now },
        create: { threadId, userId, lastReadAt: now }
      });
    }
  };
}

export const feedbackRepository = createFeedbackRepository();
