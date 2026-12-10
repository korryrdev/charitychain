import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Inbox,
  MessageSquarePlus,
  RefreshCw,
  Send,
  SendHorizontal,
} from 'lucide-react';
import {
  feedbackApi,
  type FeedbackRecipientOption,
  type FeedbackRoleGroup,
  type FeedbackThreadDetail,
  type FeedbackThreadSummary,
} from '../services/feedback.api';
import { notifyFeedbackChanged } from '../hooks/useFeedbackUnread';

export interface FeedbackPanelProps {
  pathname: string;
  currentUserId?: string;
  initialRecipientOptions?: FeedbackRecipientOption[];
  onUnreadCountChange?: (count: number) => void;
}

type FeedbackSubView = 'inbox' | 'sent' | 'compose';

function formatTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '';
  }
}

export function FeedbackPanel({
  pathname,
  currentUserId,
  initialRecipientOptions = [],
  onUnreadCountChange,
}: FeedbackPanelProps) {
  const [subView, setSubView] = useState<FeedbackSubView>('inbox');
  const [threads, setThreads] = useState<FeedbackThreadSummary[]>([]);
  const [recipientOptions, setRecipientOptions] = useState<FeedbackRecipientOption[]>(
    initialRecipientOptions,
  );
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  // Selected thread conversation view
  const [activeThread, setActiveThread] = useState<FeedbackThreadDetail | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);

  // Reply state
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);

  // Compose state
  const [recipientRoleGroup, setRecipientRoleGroup] = useState<FeedbackRoleGroup | ''>('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [composeSuccess, setComposeSuccess] = useState<string | null>(null);

  const syncUnread = useCallback(
    (count: number) => {
      const normalized = Math.max(0, Number(count ?? 0));
      onUnreadCountChange?.(normalized);
      notifyFeedbackChanged(normalized);
    },
    [onUnreadCountChange],
  );

  const loadData = useCallback(
    async ({ autoSelectUnreadBox = false }: { autoSelectUnreadBox?: boolean } = {}) => {
      setLoadingList(true);
      setListError(null);
      try {
        const [metaRes, listRes] = await Promise.all([
          feedbackApi.meta(),
          feedbackApi.list({ box: 'all', pageSize: 50 }),
        ]);

        const options = Array.isArray(metaRes?.recipientOptions) ? metaRes.recipientOptions : [];
        setRecipientOptions(options);
        setRecipientRoleGroup((prev) => prev || (options[0]?.code ?? ''));

        const items = Array.isArray(listRes?.items) ? listRes.items : [];
        setThreads(items);
        syncUnread(listRes?.unreadCount ?? metaRes?.unreadCount ?? 0);

        if (autoSelectUnreadBox) {
          const hasUnreadInbox = items.some((item) => item.direction === 'RECEIVED' && item.unread);
          const hasUnreadSent = items.some((item) => item.direction === 'SENT' && item.unread);
          if (hasUnreadInbox) {
            setSubView('inbox');
          } else if (hasUnreadSent) {
            setSubView('sent');
          }
        }
      } catch (err) {
        setListError(err instanceof Error ? err.message : 'Unable to load feedback right now.');
      } finally {
        setLoadingList(false);
      }
    },
    [syncUnread],
  );

  useEffect(() => {
    void loadData({ autoSelectUnreadBox: true });
  }, [loadData]);

  useEffect(() => {
    if (initialRecipientOptions.length > 0 && recipientOptions.length === 0) {
      setRecipientOptions(initialRecipientOptions);
      setRecipientRoleGroup((prev) => prev || initialRecipientOptions[0].code);
    }
  }, [initialRecipientOptions, recipientOptions.length]);

  const inboxThreads = useMemo(
    () => threads.filter((thread) => thread.direction === 'RECEIVED'),
    [threads],
  );
  const sentThreads = useMemo(
    () => threads.filter((thread) => thread.direction === 'SENT'),
    [threads],
  );

  const inboxUnread = useMemo(
    () => inboxThreads.filter((thread) => thread.unread).length,
    [inboxThreads],
  );
  const sentUnread = useMemo(
    () => sentThreads.filter((thread) => thread.unread).length,
    [sentThreads],
  );

  const openThread = async (threadId: string) => {
    setLoadingThread(true);
    setThreadError(null);
    setReplyError(null);
    setReplyBody('');
    try {
      const res = await feedbackApi.getThread(threadId);
      setActiveThread(res.thread);
      setThreads((prev) =>
        prev.map((item) => (item.id === threadId ? { ...item, unread: false } : item)),
      );
      syncUnread(res.unreadCount);
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Unable to open this conversation.');
    } finally {
      setLoadingThread(false);
    }
  };

  const handleComposeSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setComposeError(null);
    setComposeSuccess(null);

    const trimmedSubject = subject.trim();
    const trimmedBody = body.trim();

    if (!recipientRoleGroup) {
      setComposeError('Please choose who should receive this feedback.');
      return;
    }
    if (trimmedSubject.length < 2) {
      setComposeError('Please enter a short subject (at least 2 characters).');
      return;
    }
    if (trimmedBody.length < 2) {
      setComposeError('Please write your feedback message.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await feedbackApi.create({
        recipientRoleGroup,
        subject: trimmedSubject,
        body: trimmedBody,
        pagePath: pathname,
      });

      setSubject('');
      setBody('');
      setComposeSuccess(`Feedback sent to ${res.thread.recipientRoleLabel}.`);
      syncUnread(res.unreadCount);
      setActiveThread(res.thread);
      setSubView('sent');
      await loadData();
    } catch (err) {
      setComposeError(err instanceof Error ? err.message : 'Unable to send feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplySubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeThread) return;
    setReplyError(null);

    const trimmed = replyBody.trim();
    if (trimmed.length < 1) {
      setReplyError('Write a reply before sending.');
      return;
    }

    setSendingReply(true);
    try {
      const res = await feedbackApi.reply(activeThread.id, trimmed);
      setActiveThread(res.thread);
      setReplyBody('');
      syncUnread(res.unreadCount);
      setThreads((prev) =>
        prev.map((item) =>
          item.id === res.thread.id
            ? {
                ...item,
                unread: false,
                lastMessageAt: res.thread.lastMessageAt,
                lastMessagePreview: trimmed.slice(0, 140),
                messageCount: res.thread.messages.length,
              }
            : item,
        ),
      );
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  // Conversation Detail View
  if (activeThread || loadingThread) {
    const recipientLabel =
      activeThread?.direction === 'RECEIVED'
        ? `${activeThread.senderName} (${activeThread.senderRoleLabel})`
        : activeThread?.recipientRoleLabel;

    return (
      <div className="cc-feedback-panel">
        <div className="cc-feedback-panel__toolbar">
          <button
            type="button"
            className="cc-feedback-back"
            onClick={() => {
              setActiveThread(null);
              setThreadError(null);
              setReplyError(null);
            }}
          >
            <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Back to feedback</span>
          </button>
          {activeThread?.reference && (
            <span className="cc-feedback-ref">{activeThread.reference}</span>
          )}
        </div>

        {loadingThread && !activeThread ? (
          <p className="cc-feedback-empty">Loading conversation…</p>
        ) : threadError ? (
          <p className="cc-feedback-error" role="alert">
            {threadError}
          </p>
        ) : activeThread ? (
          <div className="cc-feedback-thread">
            <div className="cc-feedback-thread__head">
              <h3 className="cc-feedback-thread__subject">{activeThread.subject}</h3>
              <div className="cc-feedback-thread__meta">
                <span>
                  From <strong>{activeThread.senderName}</strong> ({activeThread.senderRoleLabel})
                </span>
                <span>
                  To <strong>{activeThread.recipientRoleLabel}</strong>
                </span>
                {activeThread.pagePath && (
                  <span className="cc-feedback-path">Screen: {activeThread.pagePath}</span>
                )}
              </div>
            </div>

            <div className="cc-feedback-messages" aria-label="Conversation messages">
              {activeThread.messages.map((message) => {
                const isMine = Boolean(currentUserId && message.authorId === currentUserId);
                return (
                  <article
                    key={message.id}
                    className={`cc-feedback-bubble${isMine ? ' cc-feedback-bubble--mine' : ''}`}
                  >
                    <header className="cc-feedback-bubble__head">
                      <strong>{isMine ? 'You' : message.authorName}</strong>
                      <span className="cc-feedback-role-pill">{message.authorRoleLabel}</span>
                      <time dateTime={message.createdAt}>{formatTimestamp(message.createdAt)}</time>
                    </header>
                    <p className="cc-feedback-bubble__body">{message.body}</p>
                  </article>
                );
              })}
            </div>

            <form className="cc-feedback-reply" onSubmit={handleReplySubmit}>
              <label className="cc-feedback-label" htmlFor="cc-feedback-reply-input">
                Reply to {recipientLabel}
              </label>
              <textarea
                id="cc-feedback-reply-input"
                className="cc-feedback-textarea"
                rows={3}
                maxLength={4000}
                placeholder="Write your reply…"
                value={replyBody}
                onChange={(event) => setReplyBody(event.target.value)}
                disabled={sendingReply}
              />
              {replyError && (
                <p className="cc-feedback-error" role="alert">
                  {replyError}
                </p>
              )}
              <button
                type="submit"
                className="cc-btn cc-btn--primary cc-btn--block"
                disabled={sendingReply || !replyBody.trim()}
              >
                <Send size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>{sendingReply ? 'Sending reply…' : 'Send reply'}</span>
              </button>
            </form>
          </div>
        ) : null}
      </div>
    );
  }

  const visibleThreads = subView === 'inbox' ? inboxThreads : sentThreads;

  return (
    <div className="cc-feedback-panel">
      <div className="cc-feedback-subtabs" role="tablist" aria-label="Feedback views">
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'inbox'}
          className={`cc-feedback-subtab${subView === 'inbox' ? ' is-active' : ''}`}
          onClick={() => {
            setSubView('inbox');
            setComposeSuccess(null);
          }}
        >
          <Inbox size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Inbox</span>
          {inboxUnread > 0 && (
            <span className="cc-feedback-pill" aria-label={`${inboxUnread} unread received`}>
              {inboxUnread}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subView === 'sent'}
          className={`cc-feedback-subtab${subView === 'sent' ? ' is-active' : ''}`}
          onClick={() => {
            setSubView('sent');
            setComposeSuccess(null);
          }}
        >
          <SendHorizontal size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Sent</span>
          {sentUnread > 0 && (
            <span className="cc-feedback-pill" aria-label={`${sentUnread} unread replies`}>
              {sentUnread}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subView === 'compose'}
          className={`cc-feedback-subtab${subView === 'compose' ? ' is-active' : ''}`}
          onClick={() => {
            setSubView('compose');
            setComposeError(null);
            setComposeSuccess(null);
          }}
        >
          <MessageSquarePlus size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Write</span>
        </button>
      </div>

      {composeSuccess && (
        <div className="cc-feedback-success" role="status">
          <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{composeSuccess}</span>
        </div>
      )}

      {subView === 'compose' ? (
        <form className="cc-feedback-compose" onSubmit={handleComposeSubmit}>
          <div className="cc-feedback-field">
            <label className="cc-feedback-label" htmlFor="cc-feedback-recipient">
              Send feedback to
            </label>
            <select
              id="cc-feedback-recipient"
              className="cc-feedback-input"
              value={recipientRoleGroup}
              onChange={(event) => setRecipientRoleGroup(event.target.value as FeedbackRoleGroup)}
              disabled={submitting || recipientOptions.length === 0}
              required
            >
              {recipientOptions.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
            </select>
            {recipientRoleGroup && (
              <p className="cc-feedback-hint">
                {recipientOptions.find((option) => option.code === recipientRoleGroup)?.description}
              </p>
            )}
          </div>

          <div className="cc-feedback-field">
            <label className="cc-feedback-label" htmlFor="cc-feedback-subject">
              Subject
            </label>
            <input
              id="cc-feedback-subject"
              type="text"
              className="cc-feedback-input"
              maxLength={140}
              placeholder="Brief summary of your feedback"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="cc-feedback-field">
            <label className="cc-feedback-label" htmlFor="cc-feedback-body">
              Message
            </label>
            <textarea
              id="cc-feedback-body"
              className="cc-feedback-textarea"
              rows={5}
              maxLength={4000}
              placeholder="Write your feedback, concern, or request clearly…"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              disabled={submitting}
              required
            />
            <p className="cc-feedback-hint">Attached screen context: {pathname}</p>
          </div>

          {composeError && (
            <p className="cc-feedback-error" role="alert">
              {composeError}
            </p>
          )}

          <button
            type="submit"
            className="cc-btn cc-btn--primary cc-btn--block"
            disabled={submitting || !recipientRoleGroup}
          >
            <Send size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>{submitting ? 'Sending feedback…' : 'Send feedback'}</span>
          </button>
        </form>
      ) : (
        <div className="cc-feedback-list-wrap">
          <div className="cc-feedback-list-header">
            <span className="cc-feedback-count">
              {visibleThreads.length}{' '}
              {visibleThreads.length === 1 ? 'conversation' : 'conversations'}
            </span>
            <button
              type="button"
              className="cc-feedback-refresh"
              onClick={() => void loadData()}
              disabled={loadingList}
              aria-label="Refresh feedback"
            >
              <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>

          {listError && (
            <p className="cc-feedback-error" role="alert">
              {listError}
            </p>
          )}

          {loadingList && visibleThreads.length === 0 ? (
            <p className="cc-feedback-empty">Loading feedback…</p>
          ) : visibleThreads.length === 0 ? (
            <div className="cc-feedback-empty-card">
              <p>
                {subView === 'inbox'
                  ? 'No feedback messages received yet.'
                  : 'You have not sent any feedback yet.'}
              </p>
              <button
                type="button"
                className="cc-btn cc-btn--primary cc-btn--sm"
                onClick={() => setSubView('compose')}
              >
                <MessageSquarePlus size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>Write feedback</span>
              </button>
            </div>
          ) : (
            <ul className="cc-feedback-list">
              {visibleThreads.map((thread) => (
                <li key={thread.id}>
                  <button
                    type="button"
                    className={`cc-feedback-item${thread.unread ? ' cc-feedback-item--unread' : ''}`}
                    onClick={() => void openThread(thread.id)}
                  >
                    <div className="cc-feedback-item__top">
                      <span className="cc-feedback-item__party">
                        {thread.unread && <span className="cc-feedback-dot" aria-label="Unread" />}
                        {thread.direction === 'RECEIVED'
                          ? `${thread.senderName} · ${thread.senderRoleLabel}`
                          : `To: ${thread.recipientRoleLabel}`}
                      </span>
                      <time dateTime={thread.lastMessageAt}>
                        {formatTimestamp(thread.lastMessageAt)}
                      </time>
                    </div>
                    <div className="cc-feedback-item__subject">{thread.subject}</div>
                    {thread.lastMessagePreview && (
                      <p className="cc-feedback-item__preview">{thread.lastMessagePreview}</p>
                    )}
                    <div className="cc-feedback-item__foot">
                      <span>{thread.reference}</span>
                      <span>
                        {thread.messageCount} {thread.messageCount === 1 ? 'message' : 'messages'}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
