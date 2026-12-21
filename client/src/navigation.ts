import { useEffect, useState, type MouseEvent } from "react";

export const sectionKeys = {
  projects: "项目",
  articles: "文字",
  photos: "相册",
  collections: "收集",
  friends: "友链",
} as const;
export const sectionNames = sectionKeys;
export type Section = keyof typeof sectionKeys;
export type Page = "home" | Section;

type Route = { page: Page; id?: string; q?: string };

function readRoute(): Route {
  const path = location.pathname.replace(/^\/+|\/+$/g, "");
  const params = new URLSearchParams(location.search);
  return {
    page: Object.hasOwn(sectionKeys, path) ? (path as Section) : "home",
    id: params.get("item") || undefined,
    q: params.get("q") || undefined,
  };
}

export function pageUrl(page: Page, id?: string, q?: string) {
  const params = new URLSearchParams();
  if (id) params.set("item", id);
  if (q) params.set("q", q);
  const query = params.toString();
  return `${page === "home" ? "/" : `/${page}`}${query ? `?${query}` : ""}`;
}

// Keep the application and its single audio player mounted between sections.
export function usePageNavigation() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const sync = () => setRoute(readRoute());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const navigate = (page: Page, id?: string, q?: string) => {
    const url = pageUrl(page, id, q);
    if (`${location.pathname}${location.search}` !== url)
      history.pushState(null, "", url);
    setRoute({ page, id, q });
    if (
      !id ||
      route.page !== page ||
      page === "projects" ||
      page === "articles" ||
      page === "collections"
    ) {
      document.getElementById("main")?.scrollTo({ top: 0 });
      window.scrollTo({ top: 0 });
    }
  };
  const follow = (event: MouseEvent<HTMLAnchorElement>, page: Page) => {
    if (
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    navigate(page);
  };
  return { ...route, navigate, follow };
}
