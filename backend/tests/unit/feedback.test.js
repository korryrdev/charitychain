'use strict';

import { describe, expect, it, vi } from 'vitest';
import { createFeedbackService } from '../../src/modules/feedback/feedback.service.js';
import {
  getAllowedRecipientGroups,
  resolvePrimaryRoleGroup,
  resolveUserRoleGroups
} from '../../src/modules/feedback/feedback.roles.js';

function createInMemoryFeedbackRepo() {
  const threads = new Map();
  let seq = 1;

  const users = {
    'student-1': { id: 'student-1', name: 'Amina Student', email: 'amina@students.must.ac.ke' },
    'committee-1': { id: 'committee-1', name: 'Grace Committee', email: 'committee@charitychain.org' },
    'clerk-1': { id: 'clerk-1', name: 'Brian Clerk', email: 'clerk@charitychain.org' },
    'admin-1': { id: 'admin-1', name: 'System Admin', email: 'admin@charitychain.org' },
    'donor-1': { id: 'donor-1', name: 'David Donor', email: 'donor@example.org' }
  };

  function hydrate(thread) {
    return {
      ...thread,
      sender: users[thread.senderUserId],
      recipientUser: thread.recipientUserId ? users[thread.recipientUserId] : null,
      messages: thread.messages.map((m) => ({ ...m, author: users[m.authorUserId] })),
      reads: [...thread.reads],
      _count: { messages: thread.messages.length }
    };
  }

  function matchesAccess(thread, userId, userGroups, box) {
    const isSender = thread.senderUserId === userId;
    const isInbox =
      thread.recipientUserId === userId ||
      (!thread.recipientUserId && userGroups.includes(thread.recipientRoleGroup) && !isSender);
    if (box === 'sent') return isSender;
    if (box === 'inbox') return isInbox;
    return isSender || isInbox;
  }

  return {
    async listForUser({ userId, userGroups, box = 'all' }) {
      const items = [...threads.values()]
        .filter((t) => matchesAccess(t, userId, userGroups, box))
        .sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime())
        .map((t) => {
          const full = hydrate(t);
          return {
            ...full,
            messages: full.messages.slice(-1),
            reads: full.reads.filter((r) => r.userId === userId)
          };
        });
      return { items, total: items.length };
    },

    async listAccessibleForUnread({ userId, userGroups }) {
      return [...threads.values()]
        .filter(
          (t) => matchesAccess(t, userId, userGroups, 'all') && t.lastMessageByUserId !== userId
        )
        .map((t) => ({
          id: t.id,
          lastMessageAt: t.lastMessageAt,
          lastMessageByUserId: t.lastMessageByUserId,
          reads: t.reads.filter((r) => r.userId === userId).map((r) => ({ lastReadAt: r.lastReadAt }))
        }));
    },

    async findThreadById(threadId) {
      const found = threads.get(threadId);
      return found ? hydrate(found) : null;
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
      now
    }) {
      const id = `thread-${seq++}`;
      const thread = {
        id,
        reference,
        senderUserId,
        senderRoleGroup,
        recipientRoleGroup,
        recipientUserId,
        subject,
        pagePath,
        lastMessageAt: now,
        lastMessageByUserId: senderUserId,
        createdAt: now,
        messages: [
          {
            id: `msg-${seq++}`,
            threadId: id,
            authorUserId: senderUserId,
            authorRoleGroup: senderRoleGroup,
            body,
            createdAt: now
          }
        ],
        reads: [{ threadId: id, userId: senderUserId, lastReadAt: now }]
      };
      threads.set(id, thread);
      return hydrate(thread);
    },

    async addReply({ threadId, authorUserId, authorRoleGroup, body, now }) {
      const thread = threads.get(threadId);
      thread.messages.push({
        id: `msg-${seq++}`,
        threadId,
        authorUserId,
        authorRoleGroup,
        body,
        createdAt: now
      });
      thread.lastMessageAt = now;
      thread.lastMessageByUserId = authorUserId;
      thread.reads = [
        ...thread.reads.filter((r) => r.userId !== authorUserId),
        { threadId, userId: authorUserId, lastReadAt: now }
      ];
      return hydrate(thread);
    },

    async markRead({ threadId, userId, now }) {
      const thread = threads.get(threadId);
      thread.reads = [
        ...thread.reads.filter((r) => r.userId !== userId),
        { threadId, userId, lastReadAt: now }
      ];
      return { threadId, userId, lastReadAt: now };
    }
  };
}

describe('Cross-role feedback service', () => {
  it('maps platform roles to feedback groups and computes allowed recipients', () => {
    expect(resolvePrimaryRoleGroup(['STUDENT'])).toBe('STUDENT');
    expect(resolvePrimaryRoleGroup(['CLERK', 'PHARMACY_CUSTODIAN'])).toBe('CLERK');
    expect(resolveUserRoleGroups(['ADMINISTRATOR'])).toEqual(['ADMIN']);

    const studentTargets = getAllowedRecipientGroups(['STUDENT']).map((o) => o.code);
    expect(studentTargets).toEqual(expect.arrayContaining(['COMMITTEE', 'ADMIN', 'CLERK', 'FINANCE']));
    expect(studentTargets).not.toContain('STUDENT');

    const adminTargets = getAllowedRecipientGroups(['ADMIN']).map((o) => o.code);
    expect(adminTargets).toEqual(expect.arrayContaining(['CLERK', 'COMMITTEE', 'STUDENT', 'DONOR']));
    expect(adminTargets).not.toContain('ADMIN');
  });

  it('tracks unread counters across student -> committee -> reply back to student, and clears counter once read', async () => {
    let currentTime = new Date('2026-12-11T09:00:00.000Z').getTime();
    const repo = createInMemoryFeedbackRepo();
    const audit = { recordFromContext: vi.fn().mockResolvedValue(undefined) };
    const service = createFeedbackService({
      repository: repo,
      audit,
      clock: () => new Date(currentTime)
    });

    const studentAuth = { user: { id: 'student-1' }, roles: ['STUDENT'] };
    const committeeAuth = { user: { id: 'committee-1' }, roles: ['COMMITTEE_MEMBER'] };
    const clerkAuth = { user: { id: 'clerk-1' }, roles: ['CLERK'] };

    // 1. Student writes feedback to Committee
    const created = await service.create(studentAuth, {
      recipientRoleGroup: 'COMMITTEE',
      subject: 'Need help with tuition verification',
      body: 'Please advise on the supporting document required.',
      pagePath: '/student/apply'
    });

    expect(created.thread.reference).toMatch(/^FBK-/);
    expect(created.unreadCount).toBe(0);

    // 2. Committee sees unreadCount = 1 in meta and inbox; Clerk cannot see it
    const committeeMetaBefore = await service.getMeta(committeeAuth);
    expect(committeeMetaBefore.unreadCount).toBe(1);

    const clerkMeta = await service.getMeta(clerkAuth);
    expect(clerkMeta.unreadCount).toBe(0);

    // Unauthorized role attempting to open the thread is blocked
    await expect(service.getThread(clerkAuth, created.thread.id)).rejects.toThrow(/do not have access/i);

    // 3. Committee opens thread -> auto-marked read -> unreadCount immediately drops to 0
    currentTime += 5_000;
    const openedByCommittee = await service.getThread(committeeAuth, created.thread.id);
    expect(openedByCommittee.thread.unread).toBe(false);
    expect(openedByCommittee.unreadCount).toBe(0);

    const committeeMetaAfterRead = await service.getMeta(committeeAuth);
    expect(committeeMetaAfterRead.unreadCount).toBe(0);

    // 4. Committee replies to Student -> Student now gets unreadCount = 1, Committee remains 0
    currentTime += 10_000;
    const replied = await service.reply(committeeAuth, created.thread.id, {
      body: 'Upload your latest fee statement and we will review today.'
    });
    expect(replied.unreadCount).toBe(0);
    expect(replied.thread.messages).toHaveLength(2);

    const studentMetaWithReply = await service.getMeta(studentAuth);
    expect(studentMetaWithReply.unreadCount).toBe(1);

    const studentList = await service.list(studentAuth, { box: 'sent' });
    expect(studentList.items[0].unread).toBe(true);

    // 5. Student opens thread -> unreadCount drops back to 0
    currentTime += 5_000;
    const openedByStudent = await service.getThread(studentAuth, created.thread.id);
    expect(openedByStudent.unreadCount).toBe(0);
    expect(openedByStudent.thread.messages).toHaveLength(2);

    const studentMetaAfterRead = await service.getMeta(studentAuth);
    expect(studentMetaAfterRead.unreadCount).toBe(0);
  });

  it('allows Clerk -> Admin and Admin -> Clerk feedback threads', async () => {
    const repo = createInMemoryFeedbackRepo();
    const service = createFeedbackService({ repository: repo });

    const clerkAuth = { user: { id: 'clerk-1' }, roles: ['CLERK'] };
    const adminAuth = { user: { id: 'admin-1' }, roles: ['ADMINISTRATOR'] };

    const clerkToAdmin = await service.create(clerkAuth, {
      recipientRoleGroup: 'ADMIN',
      subject: 'Inventory scanner issue',
      body: 'Barcode scanner at store B needs replacement.',
      pagePath: '/clerk/receive'
    });
    expect(clerkToAdmin.thread.recipientRoleGroup).toBe('ADMIN');
    expect((await service.getMeta(adminAuth)).unreadCount).toBe(1);

    const adminToClerk = await service.create(adminAuth, {
      recipientRoleGroup: 'CLERK',
      subject: 'Friday audit schedule',
      body: 'Please reconcile pantry batches before 4 PM.',
      pagePath: '/admin'
    });
    expect(adminToClerk.thread.recipientRoleGroup).toBe('CLERK');
    expect((await service.getMeta(clerkAuth)).unreadCount).toBe(1);
  });
});
