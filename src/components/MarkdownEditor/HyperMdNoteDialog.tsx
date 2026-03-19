import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import PopupDialog from "../PopupDialog/PopupDialog";
import type { PopupAction } from "../PopupDialog/PopupDialog";

import "codemirror/lib/codemirror.css";
import "./hypermd-dark.css";
import "./HyperMdNoteDialog.css";

type Props = {
  isOpen: boolean;
  title?: string;
  initialValue: string;
  onClose: () => void;
  onSave: (value: string) => void;
};

type PopupState = {
  title?: string;
  message: string;
  actions: PopupAction[];
};

export default function HyperMdNoteDialog({
  isOpen,
  title,
  initialValue,
  onClose,
  onSave,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editorRef = useRef<any>(null);
  const valueRef = useRef<string>(initialValue ?? "");
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [popup, setPopup] = useState<PopupState | null>(null);

  const dialogTitle = useMemo(() => title ?? "Edit Markdown Note", [title]);
  const closePopup = () => setPopup(null);

  const getTheme = () => {
    // IMPORTANT: HyperMD's live preview/WYSIWYG behaviors rely on its theme
    // (cm-s-hypermd-light). We keep that theme and recolor for dark mode via CSS.
    return "hypermd-light";
  };

  const insertImageMarkdown = (dataUrl: string, altText?: string) => {
    const editor = editorRef.current;
    const safeAlt = (altText ?? "screenshot").replace(/\r?\n/g, " ").trim();
    const safeAltMd = safeAlt
      .replace(/\\/g, "\\\\")
      .replace(/\[/g, "\\[")
      .replace(/\]/g, "\\]");
    const md = `![${safeAltMd}](${dataUrl})\n`;

    if (editor?.replaceSelection) {
      editor.replaceSelection(md, "around");
      return;
    }

    // Fallback: plain textarea.
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    el.value = el.value.slice(0, start) + md + el.value.slice(end);
    const next = start + md.length;
    el.selectionStart = next;
    el.selectionEnd = next;
    valueRef.current = el.value;
  };

  const insertImageFile = async (file: File, altText?: string) => {
    if (!file.type.startsWith("image/")) return;
    const maxBytes = 8 * 1024 * 1024;
    if (file.size > maxBytes) {
      setPopup({
        title: "Image too large",
        message: "Image is too large to embed in a note.",
        actions: [
          {
            label: "OK",
            variant: "primary",
            onClick: closePopup,
          },
        ],
      });
      return;
    }

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () =>
        reject(reader.error ?? new Error("Failed to read image"));
      reader.readAsDataURL(file);
    });

    if (!dataUrl.startsWith("data:image/")) return;
    insertImageMarkdown(dataUrl, altText ?? file.name);
  };

  const handleClipboardPaste = async (e: ClipboardEvent) => {
    const dt = e.clipboardData;
    if (!dt) return;

    const items = Array.from(dt.items ?? []);
    const imageItem = items.find((it) => (it.type ?? "").startsWith("image/"));
    if (!imageItem) return;

    const blob = imageItem.getAsFile();
    if (!blob) return;

    // Prevent CodeMirror/textarea from also pasting a giant base64 text blob.
    e.preventDefault();

    // Keep this conservative; we can raise later.
    const maxBytes = 8 * 1024 * 1024;
    if (blob.size > maxBytes) {
      setPopup({
        title: "Image too large",
        message: "Screenshot is too large to embed in a note.",
        actions: [
          {
            label: "OK",
            variant: "primary",
            onClick: closePopup,
          },
        ],
      });
      return;
    }

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () =>
        reject(reader.error ?? new Error("Failed to read image"));
      reader.readAsDataURL(blob);
    });

    if (!dataUrl.startsWith("data:image/")) return;
    insertImageMarkdown(dataUrl, "screenshot");
  };

  const handleDrop = async (e: DragEvent) => {
    const dt = e.dataTransfer;
    if (!dt) return;

    const files = Array.from(dt.files ?? []);
    const image = files.find((file) => file.type.startsWith("image/"));
    if (!image) return;

    e.preventDefault();
    await insertImageFile(image, image.name);
  };

  const handleDragOver = (e: DragEvent) => {
    const dt = e.dataTransfer;
    if (!dt) return;
    if (!Array.from(dt.types ?? []).includes("Files")) return;
    e.preventDefault();
    dt.dropEffect = "copy";
  };

  const attachDropTarget = (el: HTMLElement | null) => {
    if (!el) return () => {};
    const onDragEnter = (e: DragEvent) => {
      const dt = e.dataTransfer;
      if (!dt) return;
      if (!Array.from(dt.types ?? []).includes("Files")) return;
      e.preventDefault();
      dt.dropEffect = "copy";
    };
    el.addEventListener("drop", handleDrop as any);
    el.addEventListener("dragover", handleDragOver as any);
    el.addEventListener("dragenter", onDragEnter as any);
    return () => {
      el.removeEventListener("drop", handleDrop as any);
      el.removeEventListener("dragover", handleDragOver as any);
      el.removeEventListener("dragenter", onDragEnter as any);
    };
  };

  useEffect(() => {
    if (!isOpen) return;

    const updateTheme = () => {
      const editor = editorRef.current;
      if (!editor?.setOption) return;
      editor.setOption("theme", getTheme());
      try {
        editor.refresh();
      } catch {
        // ignore
      }
    };

    updateTheme();

    const obs = new MutationObserver(() => updateTheme());
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => obs.disconnect();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const onWindowDragEnter = (e: DragEvent) => {
      const dt = e.dataTransfer;
      if (!dt) return;
      if (!Array.from(dt.types ?? []).includes("Files")) return;
      e.preventDefault();
      dt.dropEffect = "copy";
    };

    const onWindowDragOver = (e: DragEvent) => {
      const dt = e.dataTransfer;
      if (!dt) return;
      if (!Array.from(dt.types ?? []).includes("Files")) return;
      e.preventDefault();
      dt.dropEffect = "copy";
    };

    const onWindowDrop = (e: DragEvent) => {
      const dt = e.dataTransfer;
      if (!dt) return;
      if (!Array.from(dt.types ?? []).includes("Files")) return;
      e.preventDefault();

      const target = e.target as Node | null;
      if (dialogRef.current && target && dialogRef.current.contains(target)) {
        void handleDrop(e);
      }
    };

    window.addEventListener("dragenter", onWindowDragEnter as any, true);
    window.addEventListener("dragover", onWindowDragOver as any, true);
    window.addEventListener("drop", onWindowDrop as any, true);

    return () => {
      window.removeEventListener("dragenter", onWindowDragEnter as any, true);
      window.removeEventListener("dragover", onWindowDragOver as any, true);
      window.removeEventListener("drop", onWindowDrop as any, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const el = dialogRef.current;
    if (!el) return;

    const ro = new ResizeObserver(() => {
      const editor = editorRef.current;
      if (!editor?.refresh) return;
      try {
        editor.refresh();
      } catch {
        // ignore
      }
    });

    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    valueRef.current = initialValue ?? "";
    setLoadError(null);

    let cancelled = false;

    const init = async () => {
      try {
        const mod: any = await import("hypermd");
        const HyperMD = mod?.default ?? mod;

        const textarea = textareaRef.current;
        if (!textarea) return;

        // Clean any prior instance.
        if (editorRef.current?.toTextArea) {
          editorRef.current.toTextArea();
          editorRef.current = null;
        }

        textarea.value = valueRef.current;

        const editor = HyperMD.fromTextArea(textarea, {
          // Apply suggested config first, then override what we care about.
          ...(HyperMD?.suggestedEditorConfig ?? {}),
          lineWrapping: true,
          // HyperMD's built-in mode loader relies on global CodeMirror; keep it off.
          hmdModeLoader: false,
          theme: getTheme(),
        });

        if (cancelled) {
          editor?.toTextArea?.();
          return;
        }

        editorRef.current = editor;

        // Force-apply theme (some configs can reset it post-init).
        try {
          editor.setOption("theme", getTheme());
          const wrapper = editor.getWrapperElement?.();
          if (wrapper) {
            wrapper.style.borderRadius = "0.75rem";
          }
        } catch {
          // ignore
        }

        editor.on("change", () => {
          valueRef.current = editor.getValue();
        });

        // Paste screenshots (clipboard images) as embedded markdown images.
        try {
          const wrapper: HTMLElement | null =
            editor.getWrapperElement?.() ?? null;
          if (wrapper) {
            wrapper.addEventListener("paste", handleClipboardPaste as any);
          }
        } catch {
          // ignore
        }

        // Ensure sizing is correct after the dialog is visible.
        window.setTimeout(() => {
          try {
            editor.refresh();
          } catch {
            // ignore
          }
        }, 0);
      } catch (err: any) {
        if (cancelled) return;
        setLoadError(
          err?.message ? String(err.message) : "Failed to load HyperMD"
        );
      }
    };

    void init();

    const detachWrapper = attachDropTarget(
      editorRef.current?.getWrapperElement?.() ?? null
    );
    const detachDialog = attachDropTarget(dialogRef.current);
    const detachTextarea = attachDropTarget(textareaRef.current);

    return () => {
      detachWrapper();
      detachDialog();
      detachTextarea();
      cancelled = true;
      try {
        try {
          const editor = editorRef.current;
          const wrapper: HTMLElement | null =
            editor?.getWrapperElement?.() ?? null;
          if (wrapper) {
            wrapper.removeEventListener("paste", handleClipboardPaste as any);
          }
        } catch {
          // ignore
        }
        editorRef.current?.toTextArea?.();
      } catch {
        // ignore
      }
      editorRef.current = null;
    };
  }, [isOpen, initialValue]);

  if (!isOpen) return null;

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={dialogTitle}
      onMouseDown={(e) => {
        // Click outside to close
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <PopupDialog
        isOpen={Boolean(popup)}
        title={popup?.title}
        message={popup?.message ?? ""}
        actions={popup?.actions ?? []}
        onClose={closePopup}
      />
      <div
        ref={dialogRef}
        className="hypermd-note-dialog w-[min(64rem,95vw)] h-[min(70vh,48rem)] min-w-[320px] min-h-[320px] max-w-[95vw] max-h-[90vh] rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl overflow-hidden flex flex-col"
        style={{ resize: "both" }}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-200 dark:border-neutral-800">
          <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            {dialogTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
            aria-label="Close"
          >
            <X className="h-4 w-4 text-neutral-600 dark:text-neutral-300" />
          </button>
        </div>

        <div className="px-4 py-3 flex-1 min-h-0">
          {loadError ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-900 dark:text-amber-200">
              HyperMD failed to load. Falling back to plain textarea.
            </div>
          ) : null}

          <div className="mt-3 h-full min-h-0">
            <textarea
              ref={textareaRef}
              defaultValue={initialValue ?? ""}
              className="w-full h-full min-h-0 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-3 text-sm text-neutral-900 dark:text-neutral-100 outline-none"
              placeholder="Write Markdown..."
              onChange={(e) => {
                // Only used if HyperMD fails to initialize.
                valueRef.current = e.target.value;
              }}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              const value =
                (editorRef.current?.getValue
                  ? String(editorRef.current.getValue())
                  : valueRef.current) ?? "";
              onSave(value);
            }}
            className="px-4 py-2 rounded-xl text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white transition"
          >
            Save note
          </button>
        </div>
      </div>
    </div>
  );
}
