import { useEffect, useMemo, useState } from "react";

export interface ViewerCoords {
  latitude: number;
  longitude: number;
}

const GEO_KEY = "daoyi.visitor.geo";
const GEO_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 本地缓存 7 天

function readCachedGeo(): ViewerCoords | null {
  try {
    const raw = localStorage.getItem(GEO_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { latitude?: unknown; longitude?: unknown; at?: unknown };
    if (
      typeof parsed.latitude !== "number" ||
      typeof parsed.longitude !== "number" ||
      typeof parsed.at !== "number" ||
      Date.now() - parsed.at > GEO_MAX_AGE
    )
      return null;
    return { latitude: parsed.latitude, longitude: parsed.longitude };
  } catch {
    return null;
  }
}

function writeCachedGeo(coords: ViewerCoords) {
  try {
    localStorage.setItem(
      GEO_KEY,
      JSON.stringify({ ...coords, at: Date.now() }),
    );
  } catch {
    /* 隐私模式等场景忽略 */
  }
}

let geoPromise: Promise<ViewerCoords | null> | null = null;

export function requestViewerGeo(): Promise<ViewerCoords | null> {
  if (geoPromise) return geoPromise;
  geoPromise = new Promise((resolve) => {
    const cached = readCachedGeo();
    if (cached) return resolve(cached);
    if (typeof navigator === "undefined" || !("geolocation" in navigator))
      return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: ViewerCoords = {
          latitude: Number(pos.coords.latitude.toFixed(2)),
          longitude: Number(pos.coords.longitude.toFixed(2)),
        };
        writeCachedGeo(coords);
        resolve(coords);
      },
      () => resolve(null),
      { timeout: 8000, maximumAge: GEO_MAX_AGE },
    );
  });
  return geoPromise;
}

/** 浏览器时区（无需授权、必然可得；不可用时回退站点默认）。 */
export function useViewerTimeZone(fallback: string): string {
  return useMemo(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return tz;
      }
    } catch {
      /* 忽略 */
    }
    return fallback;
  }, [fallback]);
}

const TZ_CITY_NAMES: Record<string, string> = {
  "Asia/Shanghai": "上海",
  "Asia/Hong_Kong": "香港",
  "Asia/Macau": "澳门",
  "Asia/Taipei": "台北",
  "Asia/Tokyo": "东京",
  "Asia/Seoul": "首尔",
  "Asia/Singapore": "新加坡",
  "Asia/Bangkok": "曼谷",
  "Asia/Kuala_Lumpur": "吉隆坡",
  "Asia/Jakarta": "雅加达",
  "Asia/Manila": "马尼拉",
  "Asia/Ho_Chi_Minh": "胡志明市",
  "Asia/Dubai": "迪拜",
  "Asia/Kolkata": "加尔各答",
  "Europe/London": "伦敦",
  "Europe/Paris": "巴黎",
  "Europe/Berlin": "柏林",
  "Europe/Madrid": "马德里",
  "Europe/Rome": "罗马",
  "Europe/Amsterdam": "阿姆斯特丹",
  "Europe/Moscow": "莫斯科",
  "America/New_York": "纽约",
  "America/Chicago": "芝加哥",
  "America/Denver": "丹佛",
  "America/Los_Angeles": "洛杉矶",
  "America/Toronto": "多伦多",
  "America/Vancouver": "温哥华",
  "America/Sao_Paulo": "圣保罗",
  "Australia/Sydney": "悉尼",
  "Australia/Melbourne": "墨尔本",
  "Australia/Perth": "珀斯",
  "Pacific/Auckland": "奥克兰",
};

/** 把 IANA 时区转成可读城市名：Asia/Shanghai → 上海。 */
export function timeZoneCity(timeZone: string, fallback = ""): string {
  if (TZ_CITY_NAMES[timeZone]) return TZ_CITY_NAMES[timeZone];
  const part = timeZone.split("/").pop();
  if (!part) return fallback;
  return part.replaceAll("_", " ");
}

/** 访客经纬度（授权后可用，拒绝/不支持返回 null）。 */
export function useViewerGeo(): ViewerCoords | null {
  const [coords, setCoords] = useState<ViewerCoords | null>(() =>
    readCachedGeo(),
  );
  useEffect(() => {
    if (coords) return;
    let active = true;
    void requestViewerGeo().then((next) => {
      if (active && next) setCoords(next);
    });
    return () => {
      active = false;
    };
  }, [coords]);
  return coords;
}
