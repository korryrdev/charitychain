import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HelpFab } from '../../../components/navigation/HelpFab';
import { authStore } from '../../../store/auth.store';

const { mockMeta, mockList, mockGetThread, mockCreate, mockReply, mockMarkRead } = vi.hoisted(() => ({
  mockMeta: vi.fn(),
  mockList: vi.fn(),
  mockGetThread: vi.fn(),
  mockCreate: vi.fn(),
  mockReply: vi.fn(),
  mockMarkRead: vi.fn(),
}));

vi.mock('../services/feedback.api', () => ({
  feedbackApi: {
    meta: mockMeta,
    list: mockList,
    getThread: mockGetThread,
    create: mockCreate,
    reply: mockReply,
    markRead: mockMarkRead,
  },
}));

describe('HelpFab & ContextualHelpDrawer cross-role feedback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authStore.setSession({
      user: { id: 'student-1', name: 'Amina Student', email: 'amina@students.must.ac.ke' },
      roles: ['STUDENT'],
      permissions: ['application:create'],
      mfaVerified: true,
    } as any);
  });

  afterEach(() => {
    cleanup();
    authStore.clear();
  });

  it('shows unread badge on HelpFab, clears it once thread is read, and lets user send a reply', async () => {
    const unreadThreadSummary = {
      id: 'thread-1',
      reference: 'FBK-2026-AA11BB',
      subject: 'Committee update on your bursary',
      pagePath: '/student',
      senderId: 'committee-1',
      senderName: 'Grace Committee',
      senderRoleGroup: 'COMMITTEE' as const,
      senderRoleLabel: 'Committee',
      recipientRoleGroup: 'STUDENT' as const,
      recipientRoleLabel: 'Students',
      recipientUserId: 'student-1',
      recipientUserName: 'Amina Student',
      direction: 'RECEIVED' as const,
      unread: true,
      messageCount: 1,
      lastMessageAt: '2026-12-11T09:10:00.000Z',
      lastMessagePreview: 'Please submit your updated fee statement.',
      lastMessageAuthorName: 'Grace Committee',
      createdAt: '2026-12-11T09:10:00.000Z',
    };

    const threadDetail = {
      ...unreadThreadSummary,
      unread: false,
      messages: [
        {
          id: 'msg-1',
          threadId: 'thread-1',
          authorId: 'committee-1',
          authorName: 'Grace Committee',
          authorRoleGroup: 'COMMITTEE' as const,
          authorRoleLabel: 'Committee',
          body: 'Please submit your updated fee statement.',
          createdAt: '2026-12-11T09:10:00.000Z',
        },
      ],
    };

    mockMeta.mockResolvedValue({
      userRoleGroup: 'STUDENT',
      userRoleGroups: ['STUDENT'],
      recipientOptions: [
        { code: 'COMMITTEE', label: 'Committee', description: 'Vetting committee' },
        { code: 'ADMIN', label: 'Administration', description: 'System administration' },
        { code: 'CLERK', label: 'Clerk & Inventory Desk', description: 'Goods & desk' },
      ],
      unreadCount: 1,
    });

    mockList.mockResolvedValue({
      items: [unreadThreadSummary],
      total: 1,
      unreadCount: 1,
    });

    mockGetThread.mockResolvedValue({
      thread: threadDetail,
      unreadCount: 0,
    });

    mockReply.mockResolvedValue({
      thread: {
        ...threadDetail,
        messages: [
          ...threadDetail.messages,
          {
            id: 'msg-2',
            threadId: 'thread-1',
            authorId: 'student-1',
            authorName: 'Amina Student',
            authorRoleGroup: 'STUDENT',
            authorRoleLabel: 'Students',
            body: 'Thank you, I just uploaded it!',
            createdAt: '2026-12-11T09:15:00.000Z',
          },
        ],
      },
      unreadCount: 0,
    });

    render(
      <MemoryRouter initialEntries={['/student']}>
        <HelpFab />
      </MemoryRouter>,
    );

    // Unread counter badge appears on FAB
    await waitFor(() => {
      expect(screen.getByTestId('feedback-unread-badge')).toHaveTextContent('1');
    });
    expect(mockMeta).toHaveBeenCalled();

    // Clicking FAB with unread feedback opens drawer directly on Feedback tab
    fireEvent.click(
      screen.getByRole('button', { name: /Open screen help and feedback \(1 unread\)/i }),
    );

    await waitFor(() => {
      expect(screen.getByText('Committee update on your bursary')).toBeInTheDocument();
    });

    // Opening the unread thread marks it read and removes the unread counter badge
    fireEvent.click(screen.getByText('Committee update on your bursary'));

    await waitFor(() => {
      expect(screen.queryByTestId('feedback-unread-badge')).not.toBeInTheDocument();
      expect(screen.queryByTestId('drawer-feedback-unread-badge')).not.toBeInTheDocument();
    });

    // Replying back to sender works directly inside the conversation
    fireEvent.change(screen.getByPlaceholderText('Write your reply…'), {
      target: { value: 'Thank you, I just uploaded it!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send reply/i }));

    await waitFor(() => {
      expect(mockReply).toHaveBeenCalledWith('thread-1', 'Thank you, I just uploaded it!');
      expect(screen.getByText('Thank you, I just uploaded it!')).toBeInTheDocument();
    });
  });

  it('allows composing new feedback to a chosen role group with current pagePath', async () => {
    mockMeta.mockResolvedValue({
      userRoleGroup: 'CLERK',
      userRoleGroups: ['CLERK'],
      recipientOptions: [
        { code: 'ADMIN', label: 'Administration', description: 'System admins' },
        { code: 'COMMITTEE', label: 'Committee', description: 'Vetting committee' },
      ],
      unreadCount: 0,
    });

    mockList.mockResolvedValue({
      items: [],
      total: 0,
      unreadCount: 0,
    });

    mockCreate.mockResolvedValue({
      thread: {
        id: 'thread-new',
        reference: 'FBK-2026-CC22DD',
        subject: 'Cold storage thermometer calibration',
        pagePath: '/clerk/receive',
        senderId: 'student-1',
        senderName: 'Amina Student',
        senderRoleGroup: 'CLERK',
        senderRoleLabel: 'Clerk & Inventory Desk',
        recipientRoleGroup: 'ADMIN',
        recipientRoleLabel: 'Administration',
        recipientUserId: null,
        recipientUserName: null,
        direction: 'SENT',
        unread: false,
        lastMessageAt: '2026-12-11T09:20:00.000Z',
        createdAt: '2026-12-11T09:20:00.000Z',
        messages: [
          {
            id: 'msg-new',
            threadId: 'thread-new',
            authorId: 'student-1',
            authorName: 'Amina Student',
            authorRoleGroup: 'CLERK',
            authorRoleLabel: 'Clerk & Inventory Desk',
            body: 'Please schedule calibration for unit 2.',
            createdAt: '2026-12-11T09:20:00.000Z',
          },
        ],
      },
      unreadCount: 0,
    });

    render(
      <MemoryRouter initialEntries={['/clerk/receive']}>
        <HelpFab />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open screen help' }));
    fireEvent.click(screen.getByRole('tab', { name: /Feedback/i }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Write/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Write/i }));

    fireEvent.change(screen.getByLabelText('Send feedback to'), { target: { value: 'ADMIN' } });
    fireEvent.change(screen.getByLabelText('Subject'), {
      target: { value: 'Cold storage thermometer calibration' },
    });
    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'Please schedule calibration for unit 2.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send feedback/i }));

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith({
        recipientRoleGroup: 'ADMIN',
        subject: 'Cold storage thermometer calibration',
        body: 'Please schedule calibration for unit 2.',
        pagePath: '/clerk/receive',
      });
    });
  });
});
