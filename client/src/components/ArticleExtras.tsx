import { useEffect, useState, type FormEvent } from "react";
import {
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  Heart,
  MessageSquare,
  Send,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import type {
  ArticleComment,
  ArticleCommentsResponse,
  ArticleLikeState,
} from "../../../shared/model";
import { request } from "../api";
import { useSite } from "../store";
import { ArticleShareButton, type ShareArticle } from "./ShareArticle";

function useArticleLikes(articleId: string) {
  const [state, setState] = useState<ArticleLikeState | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let active = true;
    request<ArticleLikeState>(`/api/articles/${articleId}/likes`)
      .then((value) => active && setState(value))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [articleId]);
  const toggle = async () => {
    if (!state || pending) return;
    setPending(true);
    try {
      setState(
        await request<ArticleLikeState>(`/api/articles/${articleId}/likes`, {
          method: "POST",
          body: JSON.stringify({ liked: !state.liked }),
        }),
      );
    } finally {
      setPending(false);
    }
  };
  return { state, pending, toggle };
}

type CommentNode = ArticleComment & { children: CommentNode[] };

function buildCommentTree(comments: ArticleComment[]): CommentNode[] {
  const map = new Map<string, CommentNode>();
  for (const comment of comments) map.set(comment.id, { ...comment, children: [] });
  const roots: CommentNode[] = [];
  for (const comment of comments) {
    const node = map.get(comment.id)!;
    const parent = comment.parentId ? map.get(comment.parentId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  const sortTree = (nodes: CommentNode[]) => {
    nodes.sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
    nodes.forEach((node) => sortTree(node.children));
  };
  sortTree(roots);
  return roots;
}

function countDescendants(node: CommentNode): number {
  return node.children.reduce(
    (total, child) => total + 1 + countDescendants(child),
    0,
  );
}

function ArticleComments({ articleId }: { articleId: string }) {
  const { content, auth } = useSite();
  const isAdmin = !!auth?.authenticated;
  const labels = content!.labels.sections;
  const [data, setData] = useState<ArticleCommentsResponse | null>(null);
  const [body, setBody] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyToName, setReplyToName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = () =>
    request<ArticleCommentsResponse>(`/api/articles/${articleId}/comments`)
      .then(setData)
      .catch(() => {});
  useEffect(() => {
    void load();
  }, [articleId]);

  const send = async (
    event: FormEvent,
    text: string,
    parentId: string,
    replyTo: string,
  ) => {
    event.preventDefault();
    if (pending || !text.trim()) return;
    setPending(true);
    setError("");
    try {
      await request(`/api/articles/${articleId}/comments`, {
        method: "POST",
        body: JSON.stringify({
          submissionId: crypto.randomUUID(),
          name: "",
          email: "",
          body: text.trim(),
          parentId,
          replyTo,
          website: "",
        }),
      });
      setBody("");
      setReplyBody("");
      setReplyingTo(null);
      setReplyToName("");
      await load();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setPending(false);
    }
  };

  const startReply = (node: ArticleComment) => {
    setReplyingTo(node.id);
    setReplyToName(node.name);
    setReplyBody("");
  };
  const cancelReply = () => {
    setReplyingTo(null);
    setReplyToName("");
    setReplyBody("");
  };

  const tree = data ? buildCommentTree(data.comments) : [];

  return (
    <section className="article-comments">
      <h2>
        {labels.comments}
        {data ? ` · ${data.total}` : ""}
      </h2>
      <form
        className="comment-form"
        onSubmit={(event) => void send(event, body, "", "")}
      >
        <label className="comment-body-field">
          {labels.commentBody}
          <textarea
            required
            maxLength={2000}
            rows={4}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder={labels.commentBodyPlaceholder}
          />
        </label>
        <small>{labels.commentPrivacy}</small>
        {error && <p className="form-error">{error}</p>}
        <button className="button dark" disabled={pending}>
          <Send size={15} />
          {pending ? labels.commentSending : labels.commentSubmit}
        </button>
      </form>
      <div className="comment-list">
        {tree.map((node) => (
          <CommentThread
            key={node.id}
            node={node}
            depth={0}
            articleId={articleId}
            onChanged={() => void load()}
            replyingTo={replyingTo}
            replyToName={replyToName}
            replyBody={replyBody}
            setReplyBody={setReplyBody}
            onStartReply={startReply}
            onCancelReply={cancelReply}
            onSubmitReply={(event) =>
              void send(event, replyBody, replyingTo || "", replyToName)
            }
            submitting={pending}
            isAdmin={isAdmin}
          />
        ))}
        {data && !data.comments.length && <p>{labels.commentEmpty}</p>}
      </div>
    </section>
  );
}

function CommentThread({
  node,
  depth,
  articleId,
  onChanged,
  replyingTo,
  replyToName,
  replyBody,
  setReplyBody,
  onStartReply,
  onCancelReply,
  onSubmitReply,
  submitting,
  isAdmin,
}: {
  node: CommentNode;
  depth: number;
  articleId: string;
  onChanged: () => void;
  replyingTo: string | null;
  replyToName: string;
  replyBody: string;
  setReplyBody: (value: string) => void;
  onStartReply: (node: ArticleComment) => void;
  onCancelReply: () => void;
  onSubmitReply: (event: FormEvent) => void;
  submitting: boolean;
  isAdmin: boolean;
}) {
  const { notify } = useSite();
  const [expanded, setExpanded] = useState(depth < 5);
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const isReplying = replyingTo === node.id;
  const descendants = countDescendants(node);

  const remove = async () => {
    if (deleting || pending) return;
    const message =
      descendants > 0
        ? `删除这条评论及其 ${descendants} 条回复？`
        : "删除这条评论？";
    if (!window.confirm(message)) return;
    setDeleting(true);
    try {
      await request(`/api/articles/${articleId}/comments/${node.id}`, {
        method: "DELETE",
      });
      notify("评论已删除。");
      onChanged();
    } catch (error) {
      notify((error as Error).message || "删除失败，请重试。");
    } finally {
      setDeleting(false);
    }
  };

  const react = async (value: 1 | -1) => {
    if (pending) return;
    setPending(true);
    try {
      await request(
        `/api/articles/${articleId}/comments/${node.id}/reaction`,
        { method: "POST", body: JSON.stringify({ value }) },
      );
      onChanged();
    } finally {
      setPending(false);
    }
  };

  return (
    <article className={`comment-node${depth === 0 ? " root" : ""}`}>
      <div className="comment-node-main">
        <div className="comment-node-head">
          <strong>{node.name}</strong>
          <time>{node.createdAt.slice(0, 10)}</time>
        </div>
        <p className="comment-node-body">
          {node.replyTo && (
            <span className="comment-reply-to">回复 @{node.replyTo}：</span>
          )}
          {node.body}
        </p>
        <div className="comment-node-actions">
          <button
            className={node.reaction === 1 ? "active up" : ""}
            disabled={pending}
            aria-label="点赞评论"
            onClick={() => void react(1)}
          >
            <ThumbsUp size={13} /> {node.likes || "赞"}
          </button>
          <button
            className={node.reaction === -1 ? "active down" : ""}
            disabled={pending}
            aria-label="点踩评论"
            onClick={() => void react(-1)}
          >
            <ThumbsDown size={13} /> {node.dislikes || "踩"}
          </button>
          <button onClick={() => onStartReply(node)} aria-label="回复评论">
            <CornerUpLeft size={13} /> 回复
          </button>
          {descendants > 0 && (
            <button
              className="comment-expand"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              {expanded ? "收起" : `${descendants} 条回复`}
            </button>
          )}
          {isAdmin && (
            <button
              className="comment-delete"
              disabled={deleting}
              aria-label="删除评论"
              onClick={() => void remove()}
            >
              <Trash2 size={13} /> {deleting ? "删除中…" : "删除"}
            </button>
          )}
        </div>
        {isReplying && (
          <form className="comment-inline-form" onSubmit={onSubmitReply}>
            <div className="comment-reply-hint">
              正在回复 @{replyToName}
              <button type="button" onClick={onCancelReply}>
                取消
              </button>
            </div>
            <textarea
              autoFocus
              required
              maxLength={2000}
              rows={3}
              value={replyBody}
              onChange={(event) => setReplyBody(event.target.value)}
              placeholder="写下你的回复…"
            />
            <button className="button dark" type="submit" disabled={submitting}>
              <Send size={14} /> 发送回复
            </button>
          </form>
        )}
      </div>
      {expanded && node.children.length > 0 && (
        <div className="comment-children">
          {node.children.map((child) => (
            <CommentThread
              key={child.id}
              node={child}
              depth={depth + 1}
              articleId={articleId}
              onChanged={onChanged}
              replyingTo={replyingTo}
              replyToName={replyToName}
              replyBody={replyBody}
              setReplyBody={setReplyBody}
              onStartReply={onStartReply}
              onCancelReply={onCancelReply}
              onSubmitReply={onSubmitReply}
              submitting={submitting}
              isAdmin={isAdmin}
            />
          ))}
        </div>
      )}
    </article>
  );
}

export function ArticleExtras({ article }: { article: ShareArticle }) {
  const { content } = useSite();
  const articleId = article.id;
  const labels = content!.labels.sections;
  const likes = useArticleLikes(articleId);
  return (
    <>
      <div className="article-engagement">
        <button
          className={`article-like${likes.state?.liked ? " liked" : ""}`}
          onClick={() => void likes.toggle()}
          disabled={!likes.state || likes.pending}
        >
          <Heart size={18} fill={likes.state?.liked ? "currentColor" : "none"} />
          {likes.state?.liked ? labels.liked : labels.like}
          {likes.state ? ` · ${likes.state.count}` : ""}
        </button>
        <span>
          <MessageSquare size={18} />
          {labels.comments}
        </span>
        <ArticleShareButton article={article} variant="inline" />
      </div>
      <ArticleComments articleId={articleId} />
    </>
  );
}
