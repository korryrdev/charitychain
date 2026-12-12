'use strict';

import { randomBytes } from 'node:crypto';
import { AppError } from '../../errors/AppError.js';
import { AuthorizationError } from '../../errors/AuthorizationError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { ValidationError } from '../../errors/ValidationError.js';
import { auditLogsService } from '../auditLogs/auditLogs.service.js';
import { feedbackRepository } from './feedback.repository.js';
import {
  FEEDBACK_GROUPS,
  getAllowedRecipientGroups,
  resolvePrimaryRoleGroup,
  resolveUserRoleGroups
} from './feedback.roles.js';

function newReference() {
  return `FBK-${new Date().getUTCFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export function isThreadUnreadForUser(thread, userId) {
  if (!thread || thread.lastMessageByUserId === userId) return false;
  const readRecord = Array.isArray(thread.reads)
    ? thread.reads.find((entry) => !entry.userId || entry.userId === userId)
    : null;
  if (!readRecord?.lastReadAt) return true;
  return new Date(thread.lastMessageAt).getTime() > new Date(readRecord.lastReadAt).getTime();
}

export function canAccessThread(thread, userId, userGroups) {
  if (!thread) return false;
  if (thread.senderUserId === userId) return true;
  if (thread.recipientUserId) return thread.recipientUserId === userId;
  return userGroups.includes(thread.recipientRoleGroup);
}

function mapMessage(message) {
  return {
    id: message.id,
    threadId: message.threadId,
    authorId: message.authorUserId,
    authorName: message.author?.name ?? message.author?.email ?? 'User',
    authorRoleGroup: message.authorRoleGroup,
    authorRoleLabel: FEEDBACK_GROUPS[message.authorRoleGroup]?.label ?? message.authorRoleGroup,
    body: message.body,
    createdAt: message.createdAt
  };
}

function mapThreadSummary(thread, userId) {
  const latest = Array.isArray(thread.messages) ? thread.messages[0] : null;
  const unread = isThreadUnreadForUser(thread, userId);
  return {
    id: thread.id,
    reference: thread.reference,
    subject: thread.subject,
    pagePath: thread.pagePath ?? null,
    senderId: thread.senderUserId,
    senderName: thread.sender?.name ?? thread.sender?.email ?? 'User',
    senderRoleGroup: thread.senderRoleGroup,
    senderRoleLabel: FEEDBACK_GROUPS[thread.senderRoleGroup]?.label ?? thread.senderRoleGroup,
    recipientRoleGroup: thread.recipientRoleGroup,
    recipientRoleLabel: FEEDBACK_GROUPS[thread.recipientRoleGroup]?.label ?? thread.recipientRoleGroup,
    recipientUserId: thread.recipientUserId ?? null,
    recipientUserName: thread.recipientUser?.name ?? null,
    direction: thread.senderUserId === userId ? 'SENT' : 'RECEIVED',
    unread,
    messageCount: thread._count?.messages ?? thread.messages?.length ?? 0,
    lastMessageAt: thread.lastMessageAt,
    lastMessagePreview: latest?.body ? String(latest.body).slice(0, 140) : '',
    lastMessageAuthorName: latest?.author?.name ?? null,
    createdAt: thread.createdAt
  };
}

function mapThreadDetail(thread, userId) {
  const unread = isThreadUnreadForUser(thread, userId);
  return {
    id: thread.id,
    reference: thread.reference,
    subject: thread.subject,
    pagePath: thread.pagePath ?? null,
    senderId: thread.senderUserId,
    senderName: thread.sender?.name ?? thread.sender?.email ?? 'User',
    senderRoleGroup: thread.senderRoleGroup,
    senderRoleLabel: FEEDBACK_GROUPS[thread.senderRoleGroup]?.label ?? thread.senderRoleGroup,
    recipientRoleGroup: thread.recipientRoleGroup,
    recipientRoleLabel: FEEDBACK_GROUPS[thread.recipientRoleGroup]?.label ?? thread.recipientRoleGroup,
    recipientUserId: thread.recipientUserId ?? null,
    recipientUserName: thread.recipientUser?.name ?? null,
    direction: thread.senderUserId === userId ? 'SENT' : 'RECEIVED',
    unread,
    lastMessageAt: thread.lastMessageAt,
    createdAt: thread.createdAt,
    messages: (thread.messages ?? []).map(mapMessage)
  };
}

export function createFeedbackService({
  repository = feedbackRepository,
  audit = auditLogsService,
  clock = () => new Date()
} = {}) {
  async function countUnread(userId, userGroups) {
    const candidates = await repository.listAccessibleForUnread({ userId, userGroups });
    return candidates.reduce(
      (sum, thread) => sum + (isThreadUnreadForUser(thread, userId) ? 1 : 0),
      0
    );
  }

  return {
    async getMeta(auth) {
      const userGroups = resolveUserRoleGroups(auth.roles);
      const primaryGroup = resolvePrimaryRoleGroup(auth.roles);
      const unreadCount = await countUnread(auth.user.id, userGroups);
      return {
        userRoleGroup: primaryGroup,
        userRoleGroups: userGroups,
        recipientOptions: getAllowedRecipientGroups(userGroups),
        unreadCount
      };
    },

    async list(auth, query = {}) {
      const userGroups = resolveUserRoleGroups(auth.roles);
      const [{ items, total }, unreadCount] = await Promise.all([
        repository.listForUser({
          userId: auth.user.id,
          userGroups,
          box: query.box ?? 'all',
          page: query.page ?? 1,
          pageSize: query.pageSize ?? 25
        }),
        countUnread(auth.user.id, userGroups)
      ]);
      let mapped = items.map((thread) => mapThreadSummary(thread, auth.user.id));
      if (query.unreadOnly) {
        mapped = mapped.filter((thread) => thread.unread);
      }
      return {
        items: mapped,
        total: query.unreadOnly ? mapped.length : total,
        unreadCount
      };
    },

    async getThread(auth, threadId, { markRead = true } = {}) {
      const userGroups = resolveUserRoleGroups(auth.roles);
      const thread = await repository.findThreadById(threadId);
      if (!thread) {
        throw new AppError({
          message: 'Feedback conversation not found.',
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          statusCode: 404
        });
      }
      if (!canAccessThread(thread, auth.user.id, userGroups)) {
        throw new AuthorizationError('You do not have access to this feedback conversation.');
      }

      if (markRead && isThreadUnreadForUser(thread, auth.user.id)) {
        const now = clock();
        await repository.markRead({ threadId, userId: auth.user.id, now });
        const updatedReads = [
          ...(thread.reads ?? []).filter((r) => r.userId !== auth.user.id),
          { threadId, userId: auth.user.id, lastReadAt: now }
        ];
        thread.reads = updatedReads;
      }

      const unreadCount = await countUnread(auth.user.id, userGroups);
      return {
        thread: mapThreadDetail(thread, auth.user.id),
        unreadCount
      };
    },

    async create(auth, input, auditContext = null) {
      const userGroups = resolveUserRoleGroups(auth.roles);
      const senderRoleGroup = resolvePrimaryRoleGroup(auth.roles);
      const allowedTargets = getAllowedRecipientGroups(userGroups).map((g) => g.code);

      if (!allowedTargets.includes(input.recipientRoleGroup)) {
        throw new ValidationError(
          `Your role cannot send feedback directly to ${FEEDBACK_GROUPS[input.recipientRoleGroup]?.label ?? input.recipientRoleGroup}.`
        );
      }

      const thread = await repository.createThread({
        reference: newReference(),
        senderUserId: auth.user.id,
        senderRoleGroup,
        recipientRoleGroup: input.recipientRoleGroup,
        recipientUserId: input.recipientUserId ?? null,
        subject: input.subject,
        pagePath: input.pagePath ?? null,
        body: input.body,
        now: clock()
      });

      if (auditContext && typeof audit?.recordFromContext === 'function') {
        await audit
          .recordFromContext(auditContext, {
            action: 'FEEDBACK_CREATED',
            entityType: 'FEEDBACK_THREAD',
            entityId: thread.id,
            reason: `Feedback sent to ${input.recipientRoleGroup}`,
            metadata: {
              reference: thread.reference,
              senderRoleGroup,
              recipientRoleGroup: input.recipientRoleGroup,
              pagePath: input.pagePath ?? null
            }
          })
          .catch(() => {});
      }

      const unreadCount = await countUnread(auth.user.id, userGroups);
      return {
        thread: mapThreadDetail(thread, auth.user.id),
        unreadCount
      };
    },

    async reply(auth, threadId, input, auditContext = null) {
      const userGroups = resolveUserRoleGroups(auth.roles);
      const authorRoleGroup = resolvePrimaryRoleGroup(auth.roles);
      const existing = await repository.findThreadById(threadId);
      if (!existing) {
        throw new AppError({
          message: 'Feedback conversation not found.',
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          statusCode: 404
        });
      }
      if (!canAccessThread(existing, auth.user.id, userGroups)) {
        throw new AuthorizationError('You cannot reply to this feedback conversation.');
      }

      const updated = await repository.addReply({
        threadId,
        authorUserId: auth.user.id,
        authorRoleGroup,
        body: input.body,
        now: clock()
      });

      if (auditContext && typeof audit?.recordFromContext === 'function') {
        await audit
          .recordFromContext(auditContext, {
            action: 'FEEDBACK_REPLIED',
            entityType: 'FEEDBACK_THREAD',
            entityId: updated.id,
            reason: 'Reply added to feedback thread',
            metadata: {
              reference: updated.reference,
              authorRoleGroup
            }
          })
          .catch(() => {});
      }

      const unreadCount = await countUnread(auth.user.id, userGroups);
      return {
        thread: mapThreadDetail(updated, auth.user.id),
        unreadCount
      };
    },

    async markRead(auth, threadId) {
      const userGroups = resolveUserRoleGroups(auth.roles);
      const thread = await repository.findThreadById(threadId);
      if (!thread) {
        throw new AppError({
          message: 'Feedback conversation not found.',
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          statusCode: 404
        });
      }
      if (!canAccessThread(thread, auth.user.id, userGroups)) {
        throw new AuthorizationError('You do not have access to this feedback conversation.');
      }
      await repository.markRead({ threadId, userId: auth.user.id, now: clock() });
      const unreadCount = await countUnread(auth.user.id, userGroups);
      return { threadId, read: true, unreadCount };
    }
  };
}

export const feedbackService = createFeedbackService();
