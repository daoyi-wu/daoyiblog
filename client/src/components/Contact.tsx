import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  Check,
  LockKeyhole,
  Mail,
  MessageSquare,
  RefreshCw,
  Smartphone,
  Trash2,
} from "lucide-react";
import { messageSchema, type MessageInbox } from "../../../shared/model";
import { ApiError, request } from "../api";
import { useSite } from "../store";
import { Dialog, Empty } from "./Common";

const draftKey = "hejia-homepage:contact-draft";
const blankDraft = () => ({
  submissionId: crypto.randomUUID(),
  name: "",
  email: "",
  body: "",
  website: "",
});
function readDraft() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKey) || "null");
    if (
      saved &&
      typeof saved.submissionId === "string" &&
      typeof saved.name === "string" &&
      typeof saved.email === "string" &&
      typeof saved.body === "string"
    )
      return {
        submissionId: saved.submissionId,
        name: saved.name.slice(0, 60),
        email: saved.email.slice(0, 254),
        body: saved.body.slice(0, 2000),
        website: "",
      };
  } catch {}
  return blankDraft();
}

export function ContactDialog({ onClose }: { onClose: () => void }) {
  const { content } = useSite();
  const [draft, setDraft] = useState(readDraft);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const success = useRef<HTMLDivElement>(null);
  const social = content!.social;
  const labels = content!.labels.contact;
  useEffect(() => {
    try {
      if (sent || !(draft.name || draft.email || draft.body))
        sessionStorage.removeItem(draftKey);
      else sessionStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {}
  }, [draft, sent]);
  useEffect(() => {
    if (sent) success.current?.focus();
  }, [sent]);
  const update = (
    key: "name" | "email" | "body" | "website",
    value: string,
  ) => {
    setDraft((previous) => ({
      ...previous,
      [key]: value,
      submissionId: crypto.randomUUID(),
    }));
    setError("");
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const input = messageSchema.safeParse(draft);
    if (!input.success) {
      setError(input.error.issues[0]?.message || "请检查留言内容。");
      return;
    }
    setPending(true);
    setError("");
    try {
      await request("/api/messages", {
        method: "POST",
        body: JSON.stringify(input.data),
        signal: AbortSignal.timeout(15000),
      });
      setSent(true);
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "暂时没有发送成功，内容已保留，请稍后重试。",
      );
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog
      title={sent ? labels.successTitle : labels.title}
      eyebrow="SAY HELLO"
      className="contact-dialog"
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      {sent ? (
        <div ref={success} className="contact-success" tabIndex={-1}>
          <span className="contact-success-icon">
            <Check size={26} />
          </span>
          <h3>{labels.thanks}</h3>
          <p>
            {labels.delivered}
            <br />
            {labels.replyHint}
          </p>
          <button className="button dark" onClick={onClose}>
            {labels.back}
            <ArrowUpRight size={16} />
          </button>
        </div>
      ) : (
        <form className="contact-form" onSubmit={submit}>
          <p className="contact-intro">
            {labels.intro}
          </p>
          <div className="contact-fields-row">
            <label>
              {labels.nameLabel}
              <input
                aria-label="你的称呼"
                placeholder={labels.namePlaceholder}
                autoComplete="nickname"
                required
                maxLength={60}
                value={draft.name}
                disabled={pending}
                onChange={(e) => update("name", e.target.value)}
              />
            </label>
            <label>
              {labels.emailLabel} <span className="optional">{labels.optional}</span>
              <input
                aria-label="回复邮箱"
                type="email"
                placeholder={labels.emailPlaceholder}
                autoComplete="email"
                maxLength={254}
                value={draft.email}
                disabled={pending}
                onChange={(e) => update("email", e.target.value)}
              />
            </label>
          </div>
          <label className="contact-message-label">
            {labels.messageLabel}
            <textarea
              aria-label="留言内容"
              placeholder={labels.messagePlaceholder}
              required
              maxLength={2000}
              rows={6}
              value={draft.body}
              disabled={pending}
              onChange={(e) => update("body", e.target.value)}
            />
          </label>
          <div className="contact-field-meta">
            <span>
              <LockKeyhole size={12} />
              {labels.privacy}
            </span>
            <span>{draft.body.length} / 2000</span>
          </div>
          <label className="contact-honeypot" aria-hidden="true">
            {labels.website}
            <input
              tabIndex={-1}
              autoComplete="off"
              value={draft.website}
              onChange={(e) => update("website", e.target.value)}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button lime contact-submit" disabled={pending}>
            {pending ? labels.sending : labels.submit}
            <ArrowUpRight size={17} />
          </button>
        </form>
      )}
      <div className="contact-socials">
        <span>{social.wechat || social.xiaohongshu ? labels.socials : "客户端"}</span>
        <div>
          {social.wechat && (
            <span className="contact-wechat">微信 {social.wechat}</span>
          )}
          {social.xiaohongshu && (
            <a href={social.xiaohongshu} target="_blank" rel="noreferrer">
              小红书
              <ArrowUpRight size={13} />
            </a>
          )}
          <a
            href="/download/daoyiblog-android.apk"
            download
            title="安卓 App 安装包（APK）"
          >
            <Smartphone size={13} />
            安卓 App
          </a>
        </div>
      </div>
    </Dialog>
  );
}

export function InboxDialog({
  onClose,
  onLogin,
}: {
  onClose: () => void;
  onLogin: () => void;
}) {
  const { content } = useSite();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<MessageInbox | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState("");
  const [deleting, setDeleting] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    request<MessageInbox>(`/api/messages?page=${page}`)
      .then((result) => {
        if (active) {
          setData(result);
          setExpired(false);
        }
      })
      .catch((reason) => {
        if (active) {
          setError(
            reason instanceof ApiError ? reason.message : "留言暂时无法加载。",
          );
          setExpired(reason instanceof ApiError && reason.status === 401);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, revision]);
  const change = async (
    id: string,
    method: "PATCH" | "DELETE",
    read?: boolean,
  ) => {
    setBusy(id);
    setError("");
    try {
      await request(`/api/messages/${id}`, {
        method,
        ...(method === "PATCH" ? { body: JSON.stringify({ read }) } : {}),
      });
      setDeleting("");
      if (method === "DELETE" && data?.messages.length === 1 && page > 1)
        setPage((p) => p - 1);
      else setRevision((r) => r + 1);
    } catch (reason) {
      setError(
        reason instanceof ApiError ? reason.message : "操作失败，请重试。",
      );
      setExpired(reason instanceof ApiError && reason.status === 401);
    } finally {
      setBusy("");
    }
  };
  return (
    <Dialog
      title="私人留言箱"
      eyebrow="LETTERS & LITTLE HELLOS"
      onClose={onClose}
      wide
      className="inbox-dialog"
    >
      <div className="inbox-toolbar">
        <span>
          {data
            ? `${data.total} 条留言 · ${data.unread} 条未读`
            : "仅管理员可见"}
        </span>
        <button
          className="text-button"
          disabled={loading}
          onClick={() => setRevision((r) => r + 1)}
        >
          <RefreshCw size={14} />
          刷新
        </button>
      </div>
      {error && (
        <div className="form-error" role="alert">
          {error}
          {expired && (
            <button className="text-button" onClick={onLogin}>
              重新登录
            </button>
          )}
        </div>
      )}
      {loading && (
        <p className="inbox-loading" role="status">
          正在打开留言箱…
        </p>
      )}
      {!loading && !error && !data?.messages.length && (
        <Empty>
          <MessageSquare size={27} />
          <p>还没有留言，等一句新的你好。</p>
        </Empty>
      )}
      {!expired &&
        data?.messages.map((message) => (
          <article
            key={message.id}
            className={`inbox-message ${message.read ? "" : "unread"}`}
          >
            <header>
              <h3>
                {!message.read && <i aria-label="未读" />}
                {message.name}
              </h3>
              <time dateTime={message.createdAt}>
                {new Intl.DateTimeFormat("zh-CN", {
                  timeZone: content!.location.timeZone,
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(message.createdAt))}
              </time>
            </header>
            {message.email && (
              <a className="inbox-email" href={`mailto:${message.email}`}>
                <Mail size={13} />
                {message.email}
              </a>
            )}
            <p>{message.body}</p>
            <footer>
              <button
                className="text-button"
                disabled={Boolean(busy) || loading}
                onClick={() => void change(message.id, "PATCH", !message.read)}
              >
                {message.read ? "设为未读" : "标为已读"}
              </button>
              {deleting === message.id ? (
                <span>
                  <button
                    className="inbox-delete"
                    disabled={Boolean(busy)}
                    onClick={() => void change(message.id, "DELETE")}
                  >
                    确认删除
                  </button>
                  <button onClick={() => setDeleting("")}>取消</button>
                </span>
              ) : (
                <button
                  className="inbox-delete"
                  aria-label={`删除来自${message.name}的留言`}
                  disabled={Boolean(busy) || loading}
                  onClick={() => setDeleting(message.id)}
                >
                  <Trash2 size={14} />
                  删除
                </button>
              )}
            </footer>
          </article>
        ))}
      {data && data.total > data.pageSize && (
        <div className="inbox-pagination">
          <button
            disabled={page === 1 || loading}
            onClick={() => setPage((p) => p - 1)}
          >
            上一页
          </button>
          <span>
            {page} / {Math.ceil(data.total / data.pageSize)}
          </span>
          <button
            disabled={page * data.pageSize >= data.total || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </Dialog>
  );
}
