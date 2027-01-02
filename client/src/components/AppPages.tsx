import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Lightbulb,
  LockKeyhole,
  MessageCircle,
  Pencil,
  RotateCcw,
  Search,
  Shuffle,
  User,
  X,
} from "lucide-react";
import { mediaUrl, messageSchema, type HomeContent } from "../../../shared/model";
import { ApiError, request } from "../api";
import { useSite } from "../store";
import { appVersion } from "../app-mode";
import {
  appendSentMessage,
  daysTogether,
  fileToAvatar,
  pickTint,
  readSentMessages,
  type VisitorMessage,
  type VisitorProfile,
} from "../app-visitor";

export type SearchScope = "articles" | "projects" | "collections";
export type AppTabKey = "home" | "projects" | "articles" | "collections" | "mine";

const SCOPE_LABEL: Record<SearchScope, string> = {
  articles: "文章",
  projects: "项目",
  collections: "收集",
};

const wordCount = (article: { title: string; summary: string; body: string }) =>
  `${article.title} ${article.summary} ${article.body}`.replace(/\s/g, "").length;

/* ------------------------------------------------------------------ */
/* 基础零件                                                            */
/* ------------------------------------------------------------------ */

export function VisitorAvatar({
  profile,
  className = "",
}: {
  profile: VisitorProfile;
  className?: string;
}) {
  if (profile.photo) {
    return (
      <span className={`app-avatar ${className}`}>
        <img src={profile.photo} alt="我的头像" />
      </span>
    );
  }
  return (
    <span
      className={`app-avatar ${className}`}
      style={profile.tint ? { background: profile.tint } : undefined}
    >
      <img className="app-avatar-bull" src="/assets/bull.svg" alt="默认牛头头像" />
    </span>
  );
}

export function AppBulbFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="app-bulb-fab"
      aria-label="留言 · 聊聊"
      title="留言 · 聊聊"
      onClick={onClick}
    >
      <Lightbulb size={22} strokeWidth={1.9} />
    </button>
  );
}

export function AppTopBar({
  placeholder,
  onSearch,
  onBack,
  title,
}: {
  placeholder?: string;
  onSearch?: () => void;
  onBack?: () => void;
  title?: string;
}) {
  return (
    <header className="app-topbar">
      {onBack && (
        <button type="button" className="app-circle-btn" aria-label="返回" onClick={onBack}>
          <ChevronLeft size={18} strokeWidth={2.2} />
        </button>
      )}
      {onSearch && placeholder ? (
        <button type="button" className="app-search-pill" onClick={onSearch}>
          <Search size={15} />
          <span>{placeholder}</span>
        </button>
      ) : title ? (
        <h3 className="app-topbar-title">{title}</h3>
      ) : null}
    </header>
  );
}

/* 底部 5 项 Tab：选中项用实心图标 + 绿字（对应设计稿） */
const TABS: {
  key: AppTabKey;
  label: string;
  line: ReactNode;
  solid: ReactNode;
}[] = [
  {
    key: "home",
    label: "首页",
    line: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 10.6 12 3.6l8.5 7" />
        <path d="M5.6 9.6V20a.6.6 0 0 0 .6.6h11.6a.6.6 0 0 0 .6-.6V9.6" />
        <path d="M9.8 20.6v-5.4h4.4v5.4" />
      </svg>
    ),
    solid: (
      <svg viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 2.9c.2 0 .4.1.6.2l8.3 6.9c.3.3.1.8-.3.8h-1.5v8.7c0 .6-.5 1.1-1.1 1.1h-3.9v-5.3c0-.5-.4-.9-.9-.9h-2.4c-.5 0-.9.4-.9.9v5.3H5.9c-.6 0-1.1-.5-1.1-1.1v-8.7H3.4c-.4 0-.6-.6-.3-.8l8.3-6.9c.2-.1.4-.2.6-.2Z" />
      </svg>
    ),
  },
  {
    key: "projects",
    label: "项目",
    line: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
      </svg>
    ),
    solid: (
      <svg viewBox="0 0 24 24" fill="currentColor">
        <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
      </svg>
    ),
  },
  {
    key: "articles",
    label: "文章",
    line: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 3.5h6.8L18 7.7V19.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z" />
        <path d="M13.6 3.6V8h4.2" />
        <path d="M9 12.4h6M9 15.8h6" />
      </svg>
    ),
    solid: (
      <svg viewBox="0 0 24 24" fill="currentColor">
        <path d="M7 3.5h6.8L18 7.7V19.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Zm1.6 8.9a.9.9 0 0 0 0 1.8h6.8a.9.9 0 0 0 0-1.8H8.6Zm0 3.4a.9.9 0 0 0 0 1.8h4.2a.9.9 0 0 0 0-1.8H8.6Z" />
      </svg>
    ),
  },
  {
    key: "collections",
    label: "收集",
    line: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6.5 3.5h11c.6 0 1 .4 1 1V20c0 .5-.6.8-1 .5L12 16.8l-5.5 3.7c-.4.3-1 0-1-.5V4.5c0-.6.4-1 1-1Z" />
      </svg>
    ),
    solid: (
      <svg viewBox="0 0 24 24" fill="currentColor">
        <path d="M6.5 3.5h11c.6 0 1 .4 1 1V20c0 .5-.6.8-1 .5L12 16.8l-5.5 3.7c-.4.3-1 0-1-.5V4.5c0-.6.4-1 1-1Z" />
      </svg>
    ),
  },
  {
    key: "mine",
    label: "我的",
    line: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="3.6" />
        <path d="M4.6 20c.6-3.4 3.6-5.4 7.4-5.4S18.8 16.6 19.4 20" />
      </svg>
    ),
    solid: (
      <svg viewBox="0 0 24 24" fill="currentColor">
        <circle cx="12" cy="8.2" r="4" />
        <path d="M4.2 20.4c0-3.9 3.5-6.6 7.8-6.6s7.8 2.7 7.8 6.6c0 .5-.4.8-.9.8H5.1c-.5 0-.9-.3-.9-.8Z" />
      </svg>
    ),
  },
];

export function AppTabBar({
  active,
  onTab,
}: {
  active: AppTabKey;
  onTab: (tab: AppTabKey) => void;
}) {
  return (
    <nav className="app-tabbar" aria-label="底部导航">
      {TABS.map((tab) => (
        <button
          key={tab.key}
          type="button"
          className={`app-tab${active === tab.key ? " active" : ""}`}
          aria-current={active === tab.key ? "page" : undefined}
          onClick={() => onTab(tab.key)}
        >
          {active === tab.key ? tab.solid : tab.line}
          <span>{tab.label}</span>
        </button>
      ))}
    </nav>
  );
}

function AppPageBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="app-pagebar">
      <button type="button" className="app-circle-btn" aria-label="返回" onClick={onBack}>
        <ChevronLeft size={18} strokeWidth={2.2} />
      </button>
      <h3>{title}</h3>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* 我的                                                                */
/* ------------------------------------------------------------------ */

export function AppMinePage({
  profile,
  onAvatar,
  onAbout,
  onMessages,
  onLogin,
}: {
  profile: VisitorProfile;
  onAvatar: () => void;
  onAbout: () => void;
  onMessages: () => void;
  onLogin: () => void;
}) {
  return (
    <div className="app-scroll app-mine-page">
      <section className="app-profile-card">
        <div className="app-profile-top">
          <button
            type="button"
            className="app-bull-avatar"
            aria-label="更换头像"
            onClick={onAvatar}
          >
            <VisitorAvatar profile={profile} className="large" />
            <span className="app-avatar-edit">
              <Pencil size={11} strokeWidth={2.4} />
            </span>
          </button>
          <div className="app-profile-name">
            <div className="app-profile-row">
              <strong>访客</strong>
              <span className="app-code">No.{profile.no}</span>
            </div>
            <div className="app-profile-hint">默认访客 · 无需注册，点头像可更换</div>
          </div>
        </div>
        <div className="app-quote">“ {profile.motto} ”</div>
        <div className="app-days-row">
          <span>{profile.joinedAt} 加入</span>
          <span className="right">已共同度过</span>
          <b>{daysTogether(profile.joinedAt)}</b>
          <span>天</span>
        </div>
      </section>

      <div className="app-menu-card">
        <button type="button" className="app-menu-row" onClick={onMessages}>
          <span className="app-menu-ico lime">
            <MessageCircle size={17} strokeWidth={2} />
          </span>
          <span className="app-menu-text">
            <strong>留言 · 聊聊</strong>
            <span>有问题、想法，或者只是打个招呼</span>
          </span>
          <ChevronRight className="app-menu-arrow" size={16} />
        </button>
        <button type="button" className="app-menu-row" onClick={onAbout}>
          <span className="app-menu-ico">
            <User size={17} strokeWidth={1.9} />
          </span>
          <span className="app-menu-text">
            <strong>关于博主</strong>
            <span>DaoYi 是谁、这里写些什么</span>
          </span>
          <ChevronRight className="app-menu-arrow" size={16} />
        </button>
      </div>

      <div className="app-menu-card">
        <button type="button" className="app-menu-row" onClick={onLogin}>
          <span className="app-menu-ico">
            <LockKeyhole size={17} strokeWidth={1.9} />
          </span>
          <span className="app-menu-text">
            <strong>站长登录</strong>
            <span>作者本人入口，访客不需要登录</span>
          </span>
          <ChevronRight className="app-menu-arrow" size={16} />
        </button>
      </div>

      <div className="app-mine-foot">
        DaoYi Blog · Android <b>{appVersion() || "1.0.1"}</b>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 留言 · 聊聊                                                          */
/* ------------------------------------------------------------------ */

export function AppMessagesPage({
  profile,
  onBack,
}: {
  profile: VisitorProfile;
  onBack: () => void;
}) {
  const { notify } = useSite();
  const [body, setBody] = useState("");
  const [nick, setNick] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<VisitorMessage[]>(() => readSentMessages());
  const submissionId = useRef(crypto.randomUUID());
  const MAX = 500;

  const changeBody = (value: string) => {
    submissionId.current = crypto.randomUUID();
    setBody(value);
    setError("");
  };
  const changeNick = (value: string) => {
    submissionId.current = crypto.randomUUID();
    setNick(value);
  };

  const submit = async () => {
    if (pending) return;
    const payload = {
      submissionId: submissionId.current,
      name: nick.trim() || `访客 No.${profile.no}`,
      email: "",
      body: body.trim(),
      website: "",
    };
    const parsed = messageSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "请检查留言内容。");
      return;
    }
    setPending(true);
    setError("");
    try {
      await request("/api/messages", {
        method: "POST",
        body: JSON.stringify(parsed.data),
        signal: AbortSignal.timeout(15000),
      });
      appendSentMessage({
        id: payload.submissionId,
        body: payload.body,
        name: payload.name,
        no: profile.no,
        createdAt: new Date().toISOString(),
      });
      setSent(readSentMessages());
      setBody("");
      setNick("");
      submissionId.current = crypto.randomUUID();
      notify("留言已送达，谢谢你的话。");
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
    <div className="app-layer">
      <AppPageBar title="留言 · 聊聊" onBack={onBack} />
      <div className="app-scroll app-messages-page">
        <div className="app-id-row">
          <VisitorAvatar profile={profile} className="mini" />
          <span className="app-id-name">
            <b>访客 No.{profile.no}</b>
          </span>
        </div>

        <div className="app-write-card">
          <textarea
            className="app-write-area"
            aria-label="留言内容"
            placeholder="说点什么…"
            maxLength={MAX}
            rows={4}
            value={body}
            disabled={pending}
            onChange={(event) => changeBody(event.target.value)}
          />
          <div className="app-write-count">
            {body.length} / {MAX}
          </div>
          <div className="app-write-line">
            <input
              aria-label="怎么称呼你（选填）"
              placeholder="怎么称呼你？（选填）"
              maxLength={16}
              value={nick}
              disabled={pending}
              onChange={(event) => changeNick(event.target.value)}
            />
            <span>可不填</span>
          </div>
        </div>

        {error && (
          <p className="app-form-error" role="alert">
            {error}
          </p>
        )}

        <button
          type="button"
          className="app-send-btn"
          disabled={pending || !body.trim()}
          onClick={() => void submit()}
        >
          {pending ? "发送中…" : "发送留言"}
          <ArrowRight size={14} strokeWidth={2.2} />
        </button>

        <div className="app-history-title">我发出的留言</div>
        {sent.length === 0 ? (
          <p className="app-empty-note">还没有发过留言，想说什么都可以。</p>
        ) : (
          sent.map((message) => (
            <div className="app-msg-card" key={message.id}>
              <p>{message.body}</p>
              <div className="mm">
                <span>
                  {message.createdAt.slice(0, 10)} · 留言 No.{message.no}
                </span>
                <b>已收到</b>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 关于博主                                                            */
/* ------------------------------------------------------------------ */

const splitParagraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((item) => item.trim())
    .filter(Boolean);

export function AppAboutPage({
  onBack,
  onDetail,
  onMessages,
}: {
  onBack: () => void;
  onDetail: () => void;
  onMessages: () => void;
}) {
  const { content } = useSite();
  const { profile, social, articles } = content!;
  const headline = profile.headline.replace(/\s*\n\s*/g, " ").trim();
  const role = profile.role?.trim() || "";
  const city = profile.city?.trim() || content!.location.name?.trim() || "";
  const tags = (profile.tags || []).slice(0, 4);
  const categoryCount = new Set(
    articles.map((article) => article.category).filter(Boolean),
  ).size;
  const tagCount = new Set(articles.flatMap((article) => article.tags || [])).size;
  const totalWords = (
    articles.reduce((total, article) => total + wordCount(article), 0) / 10000
  ).toFixed(2);
  const intro =
    profile.introduction.replace(/\s*\n\s*/g, " ").trim() || profile.description.trim();
  const pad2 = (value: number) => String(value).padStart(2, "0");
  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => setAvatarFailed(false), [profile.avatarId]);
  const avatarSrc = profile.avatarId ? mediaUrl(profile.avatarId, "thumb") : "";

  return (
    <div className="app-layer">
      <AppPageBar title="关于博主" onBack={onBack} />
      <div className="app-scroll app-about-page">
        <section className="app-about-card">
          <div className="app-about-head">
            <span className="app-about-avatar">
              {avatarSrc && !avatarFailed ? (
                <img
                  src={avatarSrc}
                  alt={`${profile.name} 的个人头像`}
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                profile.name.trim().slice(0, 1) || "道"
              )}
            </span>
            <div>
              <h4>{profile.name}</h4>
              {headline && <span className="app-about-headline">{headline}</span>}
            </div>
          </div>
          {(role || city) && (
            <div className="app-about-role">
              {role && <strong>{role}</strong>}
              {city && <span>{city}</span>}
            </div>
          )}
          {tags.length > 0 && (
            <div className="app-tag-row">
              {tags.map((tag, index) => (
                <span key={tag} className={`app-tag t${index + 1}`}>
                  {tag}
                </span>
              ))}
            </div>
          )}
          {intro && <p className="app-about-intro">{intro}</p>}
          <div className="app-about-stats">
            <span>
              <b>{pad2(articles.length)}</b>
              <small>文章</small>
            </span>
            <span>
              <b>{pad2(categoryCount)}</b>
              <small>分类</small>
            </span>
            <span>
              <b>{pad2(tagCount)}</b>
              <small>标签</small>
            </span>
            <span className="wide">
              <b>{totalWords}</b>
              <small>总字数(万)</small>
            </span>
          </div>
          <button type="button" className="app-about-detail-row" onClick={onDetail}>
            <span>查看详情</span>
            <ChevronRight size={15} strokeWidth={2.2} />
          </button>
        </section>

        <div className="app-about-h">联系我</div>
        <div className="app-menu-card">
          <button type="button" className="app-menu-row" onClick={onMessages}>
            <span className="app-menu-ico lime">
              <MessageCircle size={17} strokeWidth={2} />
            </span>
            <span className="app-menu-text">
              <strong>给我留言</strong>
              <span>有问题、想法，或者只是打个招呼</span>
            </span>
            <ChevronRight className="app-menu-arrow" size={16} />
          </button>
          {social.xiaohongshu && (
            <a
              className="app-menu-row"
              href={social.xiaohongshu}
              target="_blank"
              rel="noreferrer"
            >
              <span className="app-menu-ico">
                <ImageIcon size={17} strokeWidth={1.9} />
              </span>
              <span className="app-menu-text">
                <strong>小红书</strong>
                <span>日常与碎片想法</span>
              </span>
              <ChevronRight className="app-menu-arrow" size={16} />
            </a>
          )}
          {social.github && (
            <a
              className="app-menu-row"
              href={social.github}
              target="_blank"
              rel="noreferrer"
            >
              <span className="app-menu-ico">
                <LockKeyhole size={17} strokeWidth={1.9} />
              </span>
              <span className="app-menu-text">
                <strong>GitHub</strong>
                <span>代码与开源</span>
              </span>
              <ChevronRight className="app-menu-arrow" size={16} />
            </a>
          )}
        </div>

        <div className="app-about-foot">
          关于 DaoYi Blog：一个可编辑的个人空间。项目、文章与日常，都在这里。
        </div>
      </div>
    </div>
  );
}

export function AppAboutDetailPage({
  onBack,
  onMessages,
}: {
  onBack: () => void;
  onMessages: () => void;
}) {
  const { content } = useSite();
  const { profile } = content!;
  const role = profile.role?.trim() || "";
  const city = profile.city?.trim() || content!.location.name?.trim() || "";
  const paragraphs = splitParagraphs(profile.aboutBody || "");
  const identity = [profile.name, role, city].filter(Boolean).join(" · ");

  return (
    <div className="app-layer">
      <AppPageBar title="关于博主" onBack={onBack} />
      <div className="app-scroll app-about-detail">
        <h3 className="app-detail-lead">{profile.headline.trim() || profile.name}</h3>
        {identity && <div className="app-detail-sub">{identity}</div>}
        <div className="app-detail-h">认识我 / ABOUT</div>
        {paragraphs.map((paragraph, index) => (
          <p className="app-detail-p" key={index}>
            {paragraph}
          </p>
        ))}
        {profile.motto.trim() && (
          <div className="app-detail-motto">{profile.motto}</div>
        )}
        <button type="button" className="app-send-btn" onClick={onMessages}>
          给我留言
          <ArrowRight size={14} strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 更换头像                                                            */
/* ------------------------------------------------------------------ */

export function AppAvatarPage({
  profile,
  onChange,
  onBack,
}: {
  profile: VisitorProfile;
  onChange: (patch: Partial<VisitorProfile>) => void;
  onBack: () => void;
}) {
  const { notify } = useSite();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const caption = profile.photo ? "自定义照片" : profile.tint ? "随机牛头" : "默认牛头";

  const choosePhoto = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const photo = await fileToAvatar(file);
      onChange({ photo, tint: null });
      notify("头像已更换，只保存在这台手机上。");
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "换头像失败了，再试一次。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-layer">
      <AppPageBar title="更换头像" onBack={onBack} />
      <div className="app-scroll app-avatar-page">
        <div className="app-avatar-stage">
          <VisitorAvatar profile={profile} className="huge" />
          <div className="app-avatar-cap">
            当前头像：<b>{caption}</b>
          </div>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void choosePhoto(file);
          }}
        />
        <div className="app-menu-card">
          <button
            type="button"
            className="app-menu-row"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            <span className="app-menu-ico">
              <ImageIcon size={17} strokeWidth={1.9} />
            </span>
            <span className="app-menu-text">
              <strong>{busy ? "处理中…" : "从相册选择"}</strong>
              <span>选一张自己喜欢的照片</span>
            </span>
            <ChevronRight className="app-menu-arrow" size={16} />
          </button>
          <button
            type="button"
            className="app-menu-row"
            disabled={busy}
            onClick={() => onChange({ photo: null, tint: pickTint(profile.tint) })}
          >
            <span className="app-menu-ico">
              <Shuffle size={17} strokeWidth={1.9} />
            </span>
            <span className="app-menu-text">
              <strong>随机换一个</strong>
              <span>从内置的几款里随机挑</span>
            </span>
            <ChevronRight className="app-menu-arrow" size={16} />
          </button>
          <button
            type="button"
            className="app-menu-row"
            disabled={busy}
            onClick={() => onChange({ photo: null, tint: null })}
          >
            <span className="app-menu-ico lime">
              <RotateCcw size={17} strokeWidth={2} />
            </span>
            <span className="app-menu-text">
              <strong>恢复默认牛头</strong>
              <span>一键换回现在的样子</span>
            </span>
            <ChevronRight className="app-menu-arrow" size={16} />
          </button>
        </div>
        <div className="app-avatar-note">
          头像只存在这台手机上，不会上传；
          <br />
          换完回到「我的」立刻生效。不想要了就选「恢复默认牛头」。
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 搜索页                                                              */
/* ------------------------------------------------------------------ */

function Highlight({ text, query }: { text: string; query: string }) {
  const target = query.trim();
  if (!target) return <>{text}</>;
  const lower = text.toLowerCase();
  const needle = target.toLowerCase();
  const parts: ReactNode[] = [];
  let pos = 0;
  let key = 0;
  while (pos < text.length) {
    const index = lower.indexOf(needle, pos);
    if (index < 0) {
      parts.push(text.slice(pos));
      break;
    }
    if (index > pos) parts.push(text.slice(pos, index));
    parts.push(<mark key={key++}>{text.slice(index, index + target.length)}</mark>);
    pos = index + target.length;
  }
  return <>{parts}</>;
}

const stripMarkdown = (text: string) =>
  text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/[#*>`|_~\-\[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const excerptOf = (article: { summary: string; body: string }) =>
  (article.summary.trim() || stripMarkdown(article.body)).slice(0, 68);

export function AppSearchPage({
  scope,
  initialQuery,
  onBack,
  onOpen,
}: {
  scope: SearchScope;
  initialQuery: string;
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  const { content } = useSite();
  const [query, setQuery] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, []);

  // 关键词跟着写进 hash（替换当前历史，不多占一条），返回搜索页时能还原
  useEffect(() => {
    const params = new URLSearchParams();
    params.set("scope", scope);
    if (query.trim()) params.set("q", query.trim());
    history.replaceState(history.state, "", `#/search?${params.toString()}`);
  }, [query, scope]);

  const keyword = query.trim().toLowerCase();

  type Hit =
    | { kind: "articles"; item: HomeContent["articles"][number] }
    | { kind: "projects"; item: HomeContent["projects"][number] }
    | { kind: "collections"; item: HomeContent["collections"][number] };

  const hits: Hit[] = useMemo(() => {
    if (!keyword) return [];
    const has = (...fields: (string | undefined)[]) =>
      fields.join(" ").toLowerCase().includes(keyword);
    if (scope === "articles") {
      return content!.articles
        .filter((article) =>
          has(
            article.title,
            article.summary,
            article.body,
            article.category,
            (article.tags || []).join(" "),
          ),
        )
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((item) => ({ kind: "articles" as const, item }));
    }
    if (scope === "projects") {
      return content!.projects
        .filter((project) => has(project.title, project.summary, project.description))
        .map((item) => ({ kind: "projects" as const, item }));
    }
    return content!.collections
      .filter((collection) =>
        has(collection.title, collection.description, collection.source, collection.kind),
      )
      .map((item) => ({ kind: "collections" as const, item }));
  }, [keyword, scope, content]);

  const suggestions = useMemo(() => {
    const pool = [
      ...content!.articles.flatMap((article) => article.tags || []),
      ...content!.articles.map((article) => article.category),
    ].filter(Boolean);
    return Array.from(new Set(pool)).slice(0, 8);
  }, [content]);

  return (
    <div className="app-layer app-search-layer">
      <div className="app-search-head">
        <button type="button" className="app-circle-btn" aria-label="返回" onClick={onBack}>
          <ChevronLeft size={18} strokeWidth={2.2} />
        </button>
        <div className="app-search-field">
          <Search size={15} />
          <input
            ref={inputRef}
            value={query}
            aria-label={`搜索${SCOPE_LABEL[scope]}`}
            placeholder={`搜索${SCOPE_LABEL[scope]}…`}
            enterKeyHint="search"
            autoComplete="off"
            maxLength={40}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
          {query && (
            <button
              type="button"
              className="app-search-clear"
              aria-label="清空关键词"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
            >
              <X size={9} strokeWidth={3} />
            </button>
          )}
        </div>
        <button
          type="button"
          className="app-search-go"
          onClick={() => inputRef.current?.blur()}
        >
          搜索
        </button>
      </div>

      <div className="app-scroll app-search-body">
        {keyword ? (
          <>
            <div className="app-search-section">
              {hits.length
                ? `找到 ${hits.length} 条相关${SCOPE_LABEL[scope]}`
                : `没有找到相关的${SCOPE_LABEL[scope]}`}
            </div>
            <div className="app-result-list">
              {hits.map(({ kind, item }) => (
                <button
                  type="button"
                  className="app-result-row"
                  key={item.id}
                  onClick={() => onOpen(item.id)}
                >
                  {kind === "articles" && (
                    <>
                      <h4>
                        <Highlight
                          text={item.title.trim() || "未命名文字"}
                          query={query}
                        />
                      </h4>
                      <p>{excerptOf(item)}</p>
                      <div className="app-result-meta">
                        <span>{item.date.slice(0, 10)}</span>
                        <span>约 {wordCount(item).toLocaleString()} 字</span>
                      </div>
                    </>
                  )}
                  {kind === "projects" && (
                    <>
                      <h4>
                        <Highlight text={item.title} query={query} />
                      </h4>
                      <p>{item.summary}</p>
                      <div className="app-result-meta">
                        <span>项目</span>
                        <span>查看详情</span>
                      </div>
                    </>
                  )}
                  {kind === "collections" && (
                    <>
                      <h4>
                        <Highlight text={item.title} query={query} />
                      </h4>
                      <p>{item.description}</p>
                      <div className="app-result-meta">
                        <span>{item.kind || "收集"}</span>
                        <span>查看详情</span>
                      </div>
                    </>
                  )}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="app-search-section">搜点什么</div>
            <p className="app-search-hint">
              输入关键词，在{SCOPE_LABEL[scope]}里找标题、摘要和标签。
            </p>
          </>
        )}
        {suggestions.length > 0 && (
          <>
            <div className="app-search-section">大家还在搜</div>
            <div className="app-chip-row">
              {suggestions.map((word) => (
                <button
                  type="button"
                  className="app-chip"
                  key={word}
                  onClick={() => setQuery(word)}
                >
                  {word}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
