import { httpClient, type HttpClient } from '../../../services/httpClient';

export type FeedbackRoleGroup =
  | 'ADMIN'
  | 'COMMITTEE'
  | 'CLERK'
  | 'FINANCE'
  | 'AUDITOR'
  | 'STUDENT'
  | 'DONOR';

export interface FeedbackRecipientOption {
  code: FeedbackRoleGroup;
  label: string;
  description: string;
}

export interface FeedbackMetaResponse {
  userRoleGroup: FeedbackRoleGroup;
  userRoleGroups: FeedbackRoleGroup[];
  recipientOptions: FeedbackRecipientOption[];
  unreadCount: number;
}

export interface FeedbackMessageItem {
  id: string;
  threadId: string;
  authorId: string;
  authorName: string;
  authorRoleGroup: FeedbackRoleGroup;
  authorRoleLabel: string;
  body: string;
  createdAt: string;
}

export interface FeedbackThreadSummary {
  id: string;
  reference: string;
  subject: string;
  pagePath: string | null;
  senderId: string;
  senderName: string;
  senderRoleGroup: FeedbackRoleGroup;
  senderRoleLabel: string;
  recipientRoleGroup: FeedbackRoleGroup;
  recipientRoleLabel: string;
  recipientUserId: string | null;
  recipientUserName: string | null;
  direction: 'SENT' | 'RECEIVED';
  unread: boolean;
  messageCount: number;
  lastMessageAt: string;
  lastMessagePreview: string;
  lastMessageAuthorName: string | null;
  createdAt: string;
}

export interface FeedbackThreadDetail {
  id: string;
  reference: string;
  subject: string;
  pagePath: string | null;
  senderId: string;
  senderName: string;
  senderRoleGroup: FeedbackRoleGroup;
  senderRoleLabel: string;
  recipientRoleGroup: FeedbackRoleGroup;
  recipientRoleLabel: string;
  recipientUserId: string | null;
  recipientUserName: string | null;
  direction: 'SENT' | 'RECEIVED';
  unread: boolean;
  lastMessageAt: string;
  createdAt: string;
  messages: FeedbackMessageItem[];
}

export interface FeedbackListResponse {
  items: FeedbackThreadSummary[];
  total: number;
  unreadCount: number;
}

export interface FeedbackThreadResponse {
  thread: FeedbackThreadDetail;
  unreadCount: number;
}

export interface CreateFeedbackInput {
  recipientRoleGroup: FeedbackRoleGroup;
  recipientUserId?: string;
  subject: string;
  body: string;
  pagePath?: string;
}

export interface ListFeedbackQuery {
  box?: 'all' | 'inbox' | 'sent';
  unreadOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export function createFeedbackApi(client: Pick<HttpClient, 'get' | 'post'> = httpClient) {
  return Object.freeze({
    meta: (signal?: AbortSignal) => client.get<FeedbackMetaResponse>('/feedback/meta', { signal }),

    list: (query: ListFeedbackQuery = {}, signal?: AbortSignal) => {
      const params = new URLSearchParams();
      if (query.box) params.set('box', query.box);
      if (query.unreadOnly) params.set('unreadOnly', 'true');
      if (query.page) params.set('page', String(query.page));
      if (query.pageSize) params.set('pageSize', String(query.pageSize));
      const qs = params.toString();
      return client.get<FeedbackListResponse>(`/feedback${qs ? `?${qs}` : ''}`, { signal });
    },

    getThread: (threadId: string, signal?: AbortSignal) =>
      client.get<FeedbackThreadResponse>(`/feedback/${encodeURIComponent(threadId)}`, { signal }),

    create: (input: CreateFeedbackInput) =>
      client.post<FeedbackThreadResponse>('/feedback', input),

    reply: (threadId: string, body: string) =>
      client.post<FeedbackThreadResponse>(`/feedback/${encodeURIComponent(threadId)}/replies`, { body }),

    markRead: (threadId: string) =>
      client.post<{ threadId: string; read: boolean; unreadCount: number }>(
        `/feedback/${encodeURIComponent(threadId)}/read`,
      ),
  });
}

export const feedbackApi = createFeedbackApi();
