import { useMemo } from "react";
import DOMPurify from "dompurify";
import * as Marked from "marked";
import "./MarkdownPreview.css";

type Props = {
  markdown: string;
  className?: string;
};

const marked = ((mod: unknown) => {
  const candidate = (mod as any)?.marked ?? (mod as any)?.default ?? mod;
  if (!candidate || typeof (candidate as any).setOptions !== "function") {
    throw new Error("Failed to load marked parser");
  }
  return candidate as {
    setOptions: typeof Marked.setOptions;
    parse: typeof Marked.parse;
  };
})(Marked);

marked.setOptions({
  gfm: true,
  breaks: true,
});

export default function MarkdownPreview({ markdown, className }: Props) {
  const safeHtml = useMemo(() => {
    const raw = marked.parse(markdown ?? "") as string;
    return DOMPurify.sanitize(raw, {
      USE_PROFILES: { html: true },
      ADD_TAGS: ["img"],
      ADD_ATTR: ["src", "alt", "title"],
      // Allow pasted screenshots embedded as `data:image/*;base64,...`.
      // Keep this strict: only allow data URLs for images.
      ALLOWED_URI_REGEXP:
        /^(?:(?:https?|mailto|tel):|data:image\/(?:png|jpe?g|gif|webp);base64,|#|\/|\.{1,2}\/)/i,
    });
  }, [markdown]);

  return (
    <div
      className={`markdown-preview text-neutral-700 dark:text-neutral-300 ${
        className ?? ""
      }`}
      // Sanitized HTML only.
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
}
