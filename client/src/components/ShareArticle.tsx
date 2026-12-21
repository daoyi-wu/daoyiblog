import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Share2 } from "lucide-react";
import { Dialog } from "./Common";
import { useSite } from "../store";

export interface ShareArticle {
  id: string;
  title: string;
  summary?: string;
}

/** 文章深链：URL 里的 ?item= 会被路由直接还原成阅读页。 */
export function articleShareUrl(id: string) {
  return `${location.origin}/articles?item=${encodeURIComponent(id)}`;
}

async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 非安全上下文 / 拒绝授权时回退到 execCommand
  }
  const input = document.createElement("textarea");
  input.value = text;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.append(input);
  input.select();
  const ok = document.execCommand("copy");
  input.remove();
  return ok;
}

function ShareDialog({
  article,
  onClose,
}: {
  article: ShareArticle;
  onClose: () => void;
}) {
  const { notify } = useSite();
  const url = useMemo(() => articleShareUrl(article.id), [article.id]);
  const title = article.title.trim() || "未命名文字";
  const text = (article.summary || "").trim();
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    QRCode.toString(url, {
      type: "svg",
      margin: 1,
      width: 280,
      color: { dark: "#20221e", light: "#ffffff" },
    })
      .then((svg) => {
        if (active)
          setQr(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [url]);
  const copy = async () => {
    const ok = await copyText(url);
    if (ok) {
      setCopied(true);
      notify("链接已复制，粘贴给朋友即可打开这篇文章。");
    } else {
      notify("复制失败，请手动选中链接后复制。");
    }
  };
  const nativeShare = async () => {
    try {
      await navigator.share({ title, text: text || title, url });
    } catch (error) {
      if ((error as Error).name !== "AbortError")
        notify("系统分享不可用，请复制链接。");
    }
  };
  const targets = [
    {
      key: "weibo",
      label: "微博",
      href: `https://service.weibo.com/share/share.php?url=${encodeURIComponent(url)}&title=${encodeURIComponent(`《${title}》`)}`,
    },
    {
      key: "qq",
      label: "QQ",
      href: `https://connect.qq.com/widget/shareqq/index.html?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}&summary=${encodeURIComponent(text || title)}`,
    },
    {
      key: "x",
      label: "X",
      href: `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`,
    },
  ];
  return (
    <Dialog
      title="分享这篇文章"
      eyebrow="SHARE"
      onClose={onClose}
      className="share-dialog"
    >
      <p className="share-article-title">{title}</p>
      <div className="share-link-row">
        <input
          readOnly
          value={url}
          aria-label="文章链接"
          onFocus={(event) => event.currentTarget.select()}
        />
        <button type="button" className="button dark share-copy" onClick={() => void copy()}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? "已复制" : "复制链接"}
        </button>
      </div>
      {qr && (
        <div className="share-qr">
          <img src={qr} alt={`${title} 的文章链接二维码`} />
          <p>微信扫一扫，发给好友或分享到朋友圈</p>
        </div>
      )}
      <div className="share-targets">
        {targets.map((target) => (
          <a
            key={target.key}
            className="share-target"
            href={target.href}
            target="_blank"
            rel="noreferrer"
          >
            {target.label}
          </a>
        ))}
        {typeof navigator.share === "function" && (
          <button type="button" className="share-target" onClick={() => void nativeShare()}>
            <Share2 size={14} />
            系统分享
          </button>
        )}
      </div>
    </Dialog>
  );
}

export function ArticleShareButton({
  article,
  variant = "toolbar",
}: {
  article: ShareArticle;
  variant?: "toolbar" | "card" | "inline";
}) {
  const [open, setOpen] = useState(false);
  const title = article.title.trim() || "未命名文字";
  return (
    <>
      <button
        type="button"
        className={`share-trigger share-trigger-${variant}`}
        aria-label={`分享《${title}》`}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
      >
        <Share2 size={variant === "card" ? 14 : 16} />
        <span>分享</span>
      </button>
      {open && <ShareDialog article={article} onClose={() => setOpen(false)} />}
    </>
  );
}
