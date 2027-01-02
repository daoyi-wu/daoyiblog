import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { ArrowUpRight, ArrowRight, Download, Search } from "lucide-react";
import { useSite } from "./store";
import { watchSiteDay } from "./daily-refresh";
import { themeCatAsset, useSiteTheme } from "./theme";
import { mediaUrl, zonedDay } from "../../shared/model";
import { timeZoneCity, useViewerTimeZone } from "./visitorLocation";
import { Cat, Dialog, EditButton } from "./components/Common";
import {
  Hero,
  PhotoCard,
  ClockCard,
  ProjectCard,
  ArticleCard,
  CalendarCard,
  CheckinCard,
  CollectionCard,
  useClock,
  type Panel,
} from "./components/HomeCards";
import { MusicCard, SectionPlayer } from "./components/Music";
import { AdminBar, LoginDialog, ChangePasswordDialog } from "./components/Auth";
import ArticleEditorPage from "./components/ArticleEditorPage";
import {
  AppAboutDetailPage,
  AppAboutPage,
  AppAvatarPage,
  AppBulbFab,
  AppMessagesPage,
  AppMinePage,
  AppSearchPage,
  AppTabBar,
  AppTopBar,
  type AppTabKey,
  type SearchScope,
} from "./components/AppPages";
import { isAppMode, openInDefaultBrowser } from "./app-mode";
import { readVisitor, saveVisitor, type VisitorProfile } from "./app-visitor";
import type { EditorSection } from "./components/Editor";
import {
  usePageNavigation,
  pageUrl,
  sectionNames,
  type Page,
  type Section,
} from "./navigation";
const Editor = lazy(() =>
  import("./components/Editor").then((module) => ({ default: module.Editor })),
);
const ThemePicker = lazy(() =>
  import("./components/ThemePicker").then((module) => ({
    default: module.ThemePicker,
  })),
);
const ContentDialog = lazy(() =>
  import("./components/Drawers").then((module) => ({
    default: module.ContentDialog,
  })),
);
const ContentPage = lazy(() =>
  import("./components/Drawers").then((module) => ({
    default: module.ContentPage,
  })),
);
const InboxDialog = lazy(() =>
  import("./components/Contact").then((module) => ({
    default: module.InboxDialog,
  })),
);
function ModalFallback({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="正在打开…" onClose={onClose}>
      <p>稍等一下，内容马上就好。</p>
    </Dialog>
  );
}

/* ---------------- App 模式（Android 壳）：hash 表示层级页面 ---------------- */
type AppOverlay = "about" | "aboutDetail" | "avatar" | "messages" | "search" | null;
type AppHash = {
  mine: boolean;
  overlay: AppOverlay;
  scope: SearchScope;
  q: string;
};

function readAppHash(): AppHash {
  const empty: AppHash = { mine: false, overlay: null, scope: "articles", q: "" };
  if (typeof location === "undefined") return empty;
  const hash = location.hash.replace(/^#\/?/, "");
  if (!hash) return empty;
  const [path, query = ""] = hash.split("?");
  const params = new URLSearchParams(query);
  switch (path) {
    case "mine":
      return { ...empty, mine: true };
    case "about":
      return { ...empty, overlay: "about" };
    case "about/detail":
      return { ...empty, overlay: "aboutDetail" };
    case "avatar":
      return { ...empty, overlay: "avatar" };
    case "messages":
      return { ...empty, overlay: "messages" };
    case "search": {
      const scope = params.get("scope");
      return {
        ...empty,
        overlay: "search",
        scope: scope === "projects" || scope === "collections" ? scope : "articles",
        q: params.get("q") || "",
      };
    }
    default:
      return empty;
  }
}

const APP_SECTION_TITLE: Partial<Record<Page, string>> = {
  projects: "项目",
  articles: "文章",
  collections: "收集",
};
const APP_TAB_PAGES: Page[] = ["home", "projects", "articles", "collections"];
export default function App() {
  const {
    home,
    content,
    loading,
    error,
    refresh,
    toast,
    auth,
    refreshAuth,
    beginEdit,
    editing,
  } = useSite();
  useSiteTheme(content?.theme);
  const viewerTz = useViewerTimeZone(content?.location.timeZone || "Asia/Shanghai");
  const headerLocation = editing
    ? [content?.location.name, content?.location.region].filter(Boolean).join(", ")
    : timeZoneCity(viewerTz, content?.location.name || "");
  const avatarId = home?.content.profile.avatarId;
  const fallbackIcon = themeCatAsset(home?.content.theme);
  useEffect(() => {
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!favicon) return;
    favicon.type = avatarId ? "image/webp" : "image/svg+xml";
    favicon.href = avatarId ? mediaUrl(avatarId, "thumb") : fallbackIcon;
  }, [avatarId, fallbackIcon]);
  // 文章编辑用独立整页 + 独立 URL /edit?article=<id>；其余栏目仍是弹窗。
  const articleEditUrl = "/edit";
  const articleIdFromUrl = () =>
    new URLSearchParams(location.search).get("article") || crypto.randomUUID();
  const [articleEditId, setArticleEditId] = useState<string | null>(() =>
    location.pathname === articleEditUrl ? articleIdFromUrl() : null,
  );
  const [panel, setPanel] = useState<{ kind: Panel; id?: string } | null>(null),
    [editor, setEditor] = useState<EditorSection | null>(
      location.pathname === articleEditUrl ? "articles" : null,
    ),
    [login, setLogin] = useState(location.pathname === "/login"),
    [headerSearch, setHeaderSearch] = useState(false),
    [headerQuery, setHeaderQuery] = useState(""),
    [articleSearchQuery, setArticleSearchQuery] = useState(""),
    [articleHits, setArticleHits] = useState<HTMLElement[]>([]),
    [articleHitIndex, setArticleHitIndex] = useState(0);
  const route = usePageNavigation();
  // —— App 专属状态（网页里这些都不生效）——
  const isApp = isAppMode();
  const [visitor, setVisitor] = useState<VisitorProfile | null>(() =>
    isApp ? readVisitor() : null,
  );
  const [appHash, setAppHash] = useState<AppHash>(readAppHash);
  const [appScrolled, setAppScrolled] = useState(false);
  useEffect(() => {
    if (!isApp) return;
    const sync = () => setAppHash(readAppHash());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [isApp]);
  const updateVisitor = (patch: Partial<VisitorProfile>) =>
    setVisitor((previous) => {
      if (!previous) return previous;
      const next = { ...previous, ...patch };
      saveVisitor(next);
      return next;
    });
  const openAppLayer = (path: string) => {
    history.pushState({ appHash: true }, "", `#/${path}`);
    setAppHash(readAppHash());
  };
  const goAppTab = (tab: AppTabKey) => {
    if (tab === "mine") {
      if (location.hash !== "#/mine") {
        history.pushState({ appHash: true }, "", "#/mine");
      }
      setPanel(null);
      setAppHash(readAppHash());
      return;
    }
    setAppHash({ mine: false, overlay: null, scope: "articles", q: "" });
    route.navigate(tab);
  };
  const appBack = () => {
    const state = history.state as { appHash?: boolean } | null;
    if (state && typeof state === "object" && state.appHash) {
      history.back();
      return;
    }
    // 冷启动直接落在层级页时没有可回退的历史，就回到它背后的列表页
    history.replaceState(null, "", `${location.pathname}${location.search}`);
    setAppHash(readAppHash());
  };
  const readingArticle = route.page === "articles" && Boolean(route.id);
  const [inbox, setInbox] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  // 冻结返回行跟随真实头部高度（移动端头部会换行、搜索展开时高度也会变化）
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const sync = () =>
      document.documentElement.style.setProperty(
        "--header-h",
        `${Math.round(header.getBoundingClientRect().height)}px`,
      );
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(header);
    window.addEventListener("resize", sync);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [Boolean(content)]);
  useEffect(() => {
    // 文章编辑在独立页，draft 由该页自己建立，别在这里清掉。
    if (!editing) setEditor((current) => (current === "articles" ? current : null));
  }, [editing]);
  // 文章编辑：每篇文章一个独立链接，支持刷新与浏览器前进/后退。
  const editReturnUrl = useRef("/articles");
  useEffect(() => {
    const isArticleEdit = editor === "articles";
    const targetUrl = articleEditId
      ? `${articleEditUrl}?article=${encodeURIComponent(articleEditId)}`
      : articleEditUrl;
    if (isArticleEdit) {
      if (location.pathname !== articleEditUrl) {
        editReturnUrl.current = `${location.pathname}${location.search}` || "/";
      }
      if (`${location.pathname}${location.search}` !== targetUrl) {
        history.pushState(null, "", targetUrl);
      }
    } else if (location.pathname === articleEditUrl) {
      history.replaceState(null, "", editReturnUrl.current);
    }
  }, [editor, articleEditId]);
  useEffect(() => {
    const sync = () => {
      if (location.pathname === articleEditUrl) {
        setArticleEditId(
          new URLSearchParams(location.search).get("article") ||
            crypto.randomUUID(),
        );
        setEditor("articles");
      } else {
        setEditor((current) => (current === "articles" ? null : current));
      }
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const openArticleEditor = (id: string) => {
    setArticleEditId(id);
    setEditor("articles");
  };
  const main = useRef<HTMLElement>(null);
  const previousRoute = useRef({ page: route.page, id: route.id });
  const now = useClock();
  const savedTimeZone = home?.content.location.timeZone;
  useEffect(() => {
    if (savedTimeZone) return watchSiteDay(savedTimeZone, refreshAuth);
  }, [savedTimeZone]);
  useEffect(() => {
    const previous = previousRoute.current;
    const changedPage = previous.page !== route.page;
    const changedDetail =
      previous.id !== route.id &&
      (route.page === "projects" ||
        route.page === "articles" ||
        route.page === "collections");
    previousRoute.current = { page: route.page, id: route.id };
    if (changedPage || changedDetail) {
      main.current?.scrollTo({ top: 0 });
      window.scrollTo({ top: 0 });
      setAppScrolled(false);
    }
    setPanel(null);
    if (content) {
      const articleTitle =
        route.page === "articles" && route.id
          ? content.articles.find((a) => a.id === route.id)?.title.trim()
          : "";
      document.title = articleTitle
        ? `${articleTitle} · ${content.profile.name}`
        : route.page === "home"
          ? content.labels.nav.home
          : content.labels.nav[route.page];
      if (changedPage || changedDetail)
        main.current?.focus({ preventScroll: true });
    }
  }, [route.page, route.id, content?.profile.name, content?.articles]);
  const open = (kind: Panel, id?: string) => {
    if (isApp && kind === "about") return openAppLayer("about");
    if (isApp && kind === "contact") return openAppLayer("messages");
    if (Object.hasOwn(sectionNames, kind)) route.navigate(kind as Section, id);
    else setPanel({ kind, id });
  };
  const clearArticleHighlight = () => {
    const host = document.querySelector<HTMLElement>(".article-reading .prose");
    if (host) {
      host.querySelectorAll("mark.article-search-hit").forEach((mark) => {
        const parent = mark.parentNode;
        if (!parent) return;
        while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
        parent.removeChild(mark);
      });
      host.normalize();
    }
    setArticleHits([]);
    setArticleHitIndex(0);
  };
  const runArticleSearch = (query: string) => {
    clearArticleHighlight();
    const host = document.querySelector<HTMLElement>(".article-reading .prose");
    if (!query || !host) return;
    const lower = query.toLowerCase();
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.nodeValue &&
        node.nodeValue.trim() &&
        !node.parentElement?.closest("mark, code, pre")
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT,
    });
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const marks: HTMLElement[] = [];
    for (const node of nodes) {
      const text = node.nodeValue || "";
      const lowerText = text.toLowerCase();
      const ranges: [number, number][] = [];
      let pos = 0;
      while (pos < text.length) {
        const idx = lowerText.indexOf(lower, pos);
        if (idx < 0) break;
        ranges.push([idx, idx + query.length]);
        pos = idx + Math.max(1, query.length);
      }
      for (const [start, end] of ranges.reverse()) {
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, end);
        const mark = document.createElement("mark");
        mark.className = "article-search-hit";
        try {
          range.surroundContents(mark);
          marks.push(mark);
        } catch {
          // 跨越节点边界时跳过，避免破坏正文结构
        }
      }
    }
    setArticleHits(marks);
    if (marks.length) {
      setArticleHitIndex(0);
      marks[0].scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };
  const jumpArticleHit = (delta: number) => {
    if (!articleHits.length) return;
    const next =
      (articleHitIndex + delta + articleHits.length) % articleHits.length;
    setArticleHitIndex(next);
    articleHits[next].scrollIntoView({ behavior: "smooth", block: "center" });
  };
  useEffect(() => {
    if (!readingArticle) {
      clearArticleHighlight();
      setArticleSearchQuery("");
      setHeaderQuery("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readingArticle, route.id]);
  const actions = { open, edit: setEditor };
  const submitHeaderSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (route.page === "home" || route.page === "friends") return;
    const query = headerQuery.trim();
    if (readingArticle) {
      setArticleSearchQuery(query);
      runArticleSearch(query);
      return;
    }
    history.replaceState(null, "", pageUrl(route.page, undefined, query));
    route.navigate(route.page, undefined, query);
    if (!query) setHeaderSearch(false);
  };
  const clearHeaderSearch = () => {
    if (route.page === "home" || route.page === "friends") return;
    setHeaderQuery("");
    if (readingArticle) {
      setArticleSearchQuery("");
      clearArticleHighlight();
      return;
    }
    history.replaceState(null, "", pageUrl(route.page));
    route.navigate(route.page);
    setHeaderSearch(false);
  };
  const searchLabel = readingArticle
    ? "在本文搜索"
    : route.page === "home"
      ? ""
      : `搜索${sectionNames[route.page]}`;
  if (!content)
    return (
      <div className="loading-page">
        <Cat />
        <h1>{error ? "暂时没有连接上首页。" : "正在打开这个小小的空间。"}</h1>
        <p>{error || "稍等一下，好奇心正在就位。"}</p>
        {error && (
          <button className="button dark" onClick={() => void refresh()}>
            重新加载
            <ArrowRight size={16} />
          </button>
        )}
      </div>
    );
  const appLayerView = (() => {
    if (!isApp || !appHash.overlay) return null;
    switch (appHash.overlay) {
      case "about":
        return (
          <AppAboutPage
            onBack={appBack}
            onDetail={() => openAppLayer("about/detail")}
            onMessages={() => openAppLayer("messages")}
          />
        );
      case "aboutDetail":
        return (
          <AppAboutDetailPage
            onBack={appBack}
            onMessages={() => openAppLayer("messages")}
          />
        );
      case "avatar":
        return visitor ? (
          <AppAvatarPage
            profile={visitor}
            onChange={updateVisitor}
            onBack={appBack}
          />
        ) : null;
      case "messages":
        return visitor ? (
          <AppMessagesPage profile={visitor} onBack={appBack} />
        ) : null;
      case "search":
        return (
          <AppSearchPage
            key={`search:${appHash.scope}`}
            scope={appHash.scope}
            initialQuery={appHash.q}
            onBack={appBack}
            onOpen={(id) => {
              if (appHash.scope === "collections") {
                const item = content?.collections.find((c) => c.id === id);
                if (item?.url) {
                  openInDefaultBrowser(item.url);
                  return;
                }
              }
              setAppHash({ mine: false, overlay: null, scope: appHash.scope, q: "" });
              route.navigate(appHash.scope, id);
            }}
          />
        );
    }
    return null;
  })();
  return (
    <>
      <a className="skip-link" href="#main">
        跳到页面内容
      </a>
      <div
        className={`site-shell ${route.page !== "home" ? "section-shell" : ""}${isApp ? " app-shell" : ""}${isApp && appScrolled ? " is-scrolled" : ""}`}
      >
        {!isApp && (
          <>
        <AdminBar
          onLogin={() => setLogin(true)}
          onMessages={() => setInbox(true)}
          onTheme={() => setThemeOpen(true)}
          onLabels={() => {
            if (!editing) beginEdit();
            setEditor("labels");
          }}
          onPassword={() => setPasswordOpen(true)}
        />
        <header className="site-header" ref={headerRef}>
          <a
            className="brand"
            aria-label={`${content.profile.name} 首页`}
            href="/"
            onClick={(event) => route.follow(event, "home")}
          >
            <span>
              {content.labels.brand.text || content.profile.name.toLowerCase()}
              <i>.</i>
            </span>
          </a>
          {!route.id && (
            <nav aria-label="主导航">
              {(["home", ...Object.keys(sectionNames)] as Page[])
                .filter((page) => page !== "friends")
                .map((page) => (
                  <a
                    key={page}
                    href={pageUrl(page)}
                    className={route.page === page ? "active" : ""}
                    aria-current={route.page === page ? "page" : undefined}
                    onClick={(event) => route.follow(event, page)}
                  >
                    {page === "home"
                      ? content.labels.nav.home
                      : content.labels.nav[page]}
                  </a>
                ))}
            </nav>
          )}
          <div className="header-contact">
            {route.page === "home" || route.page === "friends" ? (
              <div className="header-search-spacer" aria-hidden="true" />
            ) : (
              <form
                className={`header-search${headerSearch ? " open" : ""}`}
                onSubmit={submitHeaderSearch}
              >
                {headerSearch ? (
                  <>
                    <input
                      autoFocus
                      value={headerQuery}
                      onChange={(event) => setHeaderQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") clearHeaderSearch();
                      }}
                      placeholder={searchLabel}
                      aria-label={searchLabel}
                      onBlur={() => {
                        if (!headerQuery.trim()) clearHeaderSearch();
                      }}
                    />
                    <button type="submit" aria-label="搜索">
                      <Search size={15} />
                    </button>
                    {readingArticle && articleSearchQuery && (
                      <span className="header-search-hits">
                        <small>
                          {articleHits.length
                            ? `${articleHitIndex + 1}/${articleHits.length}`
                            : "0/0"}
                        </small>
                        <button
                          type="button"
                          aria-label="上一个命中"
                          onClick={() => jumpArticleHit(-1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label="下一个命中"
                          onClick={() => jumpArticleHit(1)}
                        >
                          ↓
                        </button>
                      </span>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    className="header-search-open"
                    aria-label="打开搜索"
                    onClick={() => setHeaderSearch(true)}
                  >
                    <Search size={16} />
                  </button>
                )}
              </form>
            )}
            <span>
              <i />
              <span
                className="header-location-name"
                title={editing ? [content.location.name, content.location.region].filter(Boolean).join(", ") : headerLocation}
              >
                {headerLocation.toUpperCase()}
              </span>
              <EditButton
                label="编辑顶部地点"
                onClick={() => setEditor("location")}
              />
            </span>
            <button className="button dark" onClick={() => open("contact")}>
              {content.labels.nav.chat}
              <ArrowUpRight size={16} />
            </button>
          </div>
        </header>
          </>
        )}
        {isApp && !appHash.overlay &&
          (appHash.mine ? (
            <header className="app-topbar app-topbar-title">
              <h1>我的</h1>
            </header>
          ) : route.page === "home" ? (
            // 首页没有空白顶栏：状态栏下沿只压一条 1px 细线，内容紧贴着它往下滚
            <div className="app-top-line" aria-hidden="true" />
          ) : APP_SECTION_TITLE[route.page] ? (
            <AppTopBar
              placeholder={`搜索${APP_SECTION_TITLE[route.page]}…`}
              onSearch={() => openAppLayer(`search?scope=${route.page}`)}
              onBack={route.id ? () => history.back() : undefined}
            />
          ) : (
            <AppTopBar
              title={route.page === "photos" ? "相册" : "友链"}
              onBack={() => history.back()}
            />
          ))}
        <main
          ref={main}
          id="main"
          tabIndex={-1}
          onScroll={(event) => {
            if (!isApp) return;
            const next = event.currentTarget.scrollTop > 4;
            setAppScrolled((previous) => (previous === next ? previous : next));
          }}
          className={
            isApp && (appHash.mine || appHash.overlay)
              ? "app-page"
              : route.page === "home"
                ? "bento-grid"
                : `section-page section-${route.page}`
          }
        >
          {isApp && appLayerView ? (
            appLayerView
          ) : isApp && appHash.mine ? (
            visitor && (
              <AppMinePage
                profile={visitor}
                onAvatar={() => openAppLayer("avatar")}
                onAbout={() => openAppLayer("about")}
                onMessages={() => openAppLayer("messages")}
                onLogin={() => setLogin(true)}
              />
            )
          ) : route.page === "home" ? (
            <>
              <div className="bento-row top-row">
                {!isApp && <Hero {...actions} />}
                {!isApp && <PhotoCard {...actions} />}
                <ClockCard now={now} edit={setEditor} />
              </div>
              <div className="bento-row middle-row">
                <ProjectCard {...actions} />
                <ArticleCard {...actions} />
                <CalendarCard now={now} />
              </div>
              <div className="bento-row bottom-row">
                <CheckinCard />
                <CollectionCard {...actions} />
                <MusicCard
                  onEdit={() => setEditor("tracks")}
                  onContact={() => open("contact")}
                />
              </div>
            </>
          ) : (
            <Suspense fallback={null}>
              <ContentPage
                key={`${route.page}:${route.q || ""}`}
                panel={route.page}
                id={route.id}
                query={route.q}
                onSelect={(id) => route.navigate(route.page, id)}
                onEdit={() => setEditor(route.page as Section)}
                onEditArticle={openArticleEditor}
                onCreateArticle={() => openArticleEditor(crypto.randomUUID())}
              />
            </Suspense>
          )}
        </main>
        {!isApp && (
        <footer className="site-footer">
          <span>
            © {zonedDay(now, editing ? content.location.timeZone : viewerTz).slice(0, 4)}{" "}
            {content.profile.name}
          </span>
          {route.page !== "home" && <SectionPlayer />}
          <div>
            <a
              className="footer-app-link"
              href="/download/daoyiblog-android.apk"
              download
              title="下载安卓 App（APK）"
            >
              <Download size={11} />
              安卓 App
            </a>
            <button onClick={() => setLogin(true)}>
              {auth?.authenticated
                ? content.labels.footer.administrator
                : content.labels.footer.admin}
            </button>
          </div>
        </footer>
        )}
        {isApp &&
          !appHash.overlay &&
          (appHash.mine || (APP_TAB_PAGES.includes(route.page) && !route.id)) && (
            <AppTabBar
              active={appHash.mine ? "mine" : (route.page as AppTabKey)}
              onTab={goAppTab}
            />
          )}
        {isApp && !appHash.overlay && !appHash.mine && route.page === "home" && (
          <AppBulbFab onClick={() => openAppLayer("messages")} />
        )}
      </div>
      {!isApp && (
        <a
          className="web-download-fab"
          href="/download/daoyiblog-android.apk"
          download
          aria-label="下载安卓 App"
          title="下载安卓 App（APK）"
        >
          <Download size={20} strokeWidth={1.9} />
        </a>
      )}
      {panel && (
        <Suspense fallback={<ModalFallback onClose={() => setPanel(null)} />}>
          <ContentDialog
            key={`${panel.kind}:${panel.id}`}
            panel={panel.kind}
            id={panel.id}
            onClose={() => setPanel(null)}
            onEdit={
              panel.kind === "about"
                ? () => {
                    setPanel(null);
                    setEditor("profile");
                  }
                : undefined
            }
          />
        </Suspense>
      )}{" "}
      {editor === "articles" && articleEditId ? (
        <ArticleEditorPage
          key={articleEditId}
          articleId={articleEditId}
          onClose={() => setEditor(null)}
          onCreateNew={() => setArticleEditId(crypto.randomUUID())}
        />
      ) : (
        editor && (
          <Suspense fallback={<ModalFallback onClose={() => setEditor(null)} />}>
            <Editor
              key={editor}
              section={editor}
              onClose={() => setEditor(null)}
            />
          </Suspense>
        )
      )}{" "}
      {inbox && auth?.authenticated && (
        <Suspense fallback={<ModalFallback onClose={() => setInbox(false)} />}>
          <InboxDialog
            onClose={() => setInbox(false)}
            onLogin={() => {
              setInbox(false);
              setLogin(true);
            }}
          />
        </Suspense>
      )}
      {themeOpen && auth?.authenticated && (
        <Suspense
          fallback={<ModalFallback onClose={() => setThemeOpen(false)} />}
        >
          <ThemePicker onClose={() => setThemeOpen(false)} />
        </Suspense>
      )}
      {login && (
        <LoginDialog
          onClose={() => {
            setLogin(false);
            if (location.pathname === "/login")
              history.replaceState(null, "", "/");
          }}
        />
      )}
      {passwordOpen && (
        <ChangePasswordDialog onClose={() => setPasswordOpen(false)} />
      )}
      {toast && (
        <div className="toast" role="status">
          <Cat />
          {toast}
        </div>
      )}
      {loading && (
        <span className="refresh-indicator" role="status">
          正在更新…
        </span>
      )}
    </>
  );
}
