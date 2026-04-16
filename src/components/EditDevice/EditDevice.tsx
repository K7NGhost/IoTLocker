import { useEffect, useMemo, useRef, useState } from "react";
import { X, Trash, FileImage, FileText, File } from "lucide-react";
import type { CreateDeviceDto } from "../../api/dtos/CreateDeviceDto";
import { useAppDispatch } from "../../state/hooks";
import { deviceUpserted } from "../../state/devicesSlice";
import type { DeviceSummary } from "../../models/DeviceSummary";
import { ICON_KEYS, getIconImage } from "../../utils/iconImages";
import {
  filterDisplayTags,
  getIconKeyFromTags,
  withIconTag,
} from "../../utils/deviceIcon";
import { getDistinctTagColors } from "../DeviceCard/TagColors";
import PopupDialog from "../PopupDialog/PopupDialog";
import type { PopupAction } from "../PopupDialog/PopupDialog";
import {
  isNativeHostAvailable,
  sendBridgeCommand,
  subscribeNativeEvent,
} from "../../utils/nativeBridge";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  device: any;
  onUpdate: (updatedDevice: any) => void;
};

type FileWithPreview = CreateDeviceDto["files"][0] & {
  preview?: string | null;
};

type PopupState = {
  title?: string;
  message: string;
  actions: PopupAction[];
};

type BrowserFileWithPath = File & {
  webkitRelativePath?: string;
};

const normalizeFolderName = (value: string | null | undefined) => {
  const trimmed = String(value ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
};

const dedupeFolderNames = (names: Array<string | null | undefined>) => {
  const seen = new Set<string>();
  const ordered: string[] = [];

  names.forEach((name) => {
    const normalized = normalizeFolderName(name);
    if (!normalized) return;

    const key = normalized.toLocaleLowerCase();
    if (seen.has(key)) return;

    seen.add(key);
    ordered.push(normalized);
  });

  return ordered;
};

const getRelativeFolderPath = (webkitRelativePath?: string) => {
  const segments = String(webkitRelativePath ?? "")
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean);

  if (segments.length <= 1) return null;
  return segments.slice(0, -1).join("/");
};

const emptyFormData = {
  name: "",
  manufacturer: "",
  modelNumber: "",
  tags: [] as string[],
  isFavorite: false,
  hasDatasheet: false,
  description: "",
};

const normalizeIncoming = (raw: any) => {
  const tags = (raw?.tags ?? raw?.Tags ?? []) as unknown;
  const files = (raw?.files ?? raw?.Files ?? []) as any[];
  const externalLinks = (raw?.externalLinks ??
    raw?.ExternalLinks ??
    []) as any[];
  const folderNames = (raw?.folderNames ?? raw?.FolderNames ?? []) as any[];

  return {
    id: String(raw?.id ?? raw?.Id ?? "").trim(),
    name: String(raw?.name ?? raw?.Name ?? ""),
    manufacturer: String(raw?.manufacturer ?? raw?.Manufacturer ?? ""),
    modelNumber: String(raw?.modelNumber ?? raw?.ModelNumber ?? ""),
    tags: Array.isArray(tags)
      ? tags.filter((t: any) => typeof t === "string")
      : ([] as string[]),
    isFavorite: Boolean(raw?.isFavorite ?? raw?.IsFavorite ?? false),
    hasDatasheet: Boolean(raw?.hasDatasheet ?? raw?.HasDatasheet ?? false),
    description: String(raw?.description ?? raw?.Description ?? ""),
    files: Array.isArray(files) ? files : [],
    folderNames: Array.isArray(folderNames) ? folderNames : [],
    externalLinks: Array.isArray(externalLinks) ? externalLinks : [],
  };
};

export default function EditDevice({
  isOpen,
  onClose,
  device,
  onUpdate,
}: Props) {
  const dispatch = useAppDispatch();
  const [loading] = useState(false);

  const inputBase =
    "w-full px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 " +
    "border border-neutral-300 dark:border-neutral-700 " +
    "text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 " +
    "focus:outline-none focus:ring-2 focus:ring-blue-500 transition";

  const [formData, setFormData] = useState(emptyFormData);
  const [popup, setPopup] = useState<PopupState | null>(null);
  const [iconKey, setIconKey] = useState<string>("");
  const [newTag, setNewTag] = useState("");

  const [files, setFiles] = useState<FileWithPreview[]>([]);
  const [datasheetFile, setDatasheetFile] = useState<FileWithPreview | null>(
    null,
  );
  const [showPreview, setShowPreview] = useState(false);
  const [folderNames, setFolderNames] = useState<string[]>([]);
  const [newFolderName, setNewFolderName] = useState("");
  const [newLinkLabel, setNewLinkLabel] = useState("");
  const [newLinkUrl, setNewLinkUrl] = useState("");
  const [links, setLinks] = useState<{ label: string; url: string }[]>([]);
  const folderUploadRef = useRef<HTMLInputElement | null>(null);

  const tagColorsByTag = useMemo(
    () => getDistinctTagColors(formData.tags),
    [formData.tags],
  );

  const hasWebViewHost = useMemo(() => isNativeHostAvailable(), []);

  const availableFolderNames = useMemo(
    () =>
      dedupeFolderNames([
        ...folderNames,
        ...files.map((file) => file.folderName),
        datasheetFile?.folderName,
      ]),
    [datasheetFile?.folderName, files, folderNames],
  );

  useEffect(() => {
    if (!isOpen) return;

    const d = normalizeIncoming(device);
    setFormData({
      name: d.name,
      manufacturer: d.manufacturer,
      modelNumber: d.modelNumber,
      tags: filterDisplayTags(d.tags),
      isFavorite: d.isFavorite,
      hasDatasheet: d.hasDatasheet,
      description: d.description,
    });
    setIconKey(getIconKeyFromTags(d.tags) ?? "");
    setNewTag("");
    setShowPreview(false);
    setNewLinkLabel("");
    setNewLinkUrl("");

    const normalizedFiles: FileWithPreview[] = (d.files ?? [])
      .map((f: any) => ({
        fileName: String(f?.fileName ?? f?.FileName ?? ""),
        filePath: (f?.filePath ?? f?.FilePath ?? null) as any,
        fileType: (f?.fileType ?? f?.FileType ?? null) as any,
        folderName: normalizeFolderName(
          (f?.folderName ?? f?.FolderName ?? null) as any,
        ),
        accessToken: null,
        preview: null,
      }))
      .filter((f) => Boolean(f.fileName));

    setFiles(normalizedFiles);
    setFolderNames(
      dedupeFolderNames([
        ...(Array.isArray(d.folderNames) ? d.folderNames : []),
        ...normalizedFiles.map((file) => file.folderName),
      ]),
    );
    setDatasheetFile(null);
    setNewFolderName("");

    const normalizedLinks = (d.externalLinks ?? [])
      .map((l: any) => ({
        label: String(l?.title ?? l?.Title ?? l?.label ?? l?.Label ?? "Link"),
        url: String(l?.url ?? l?.Url ?? ""),
      }))
      .filter((l) => Boolean(l.url));

    setLinks(normalizedLinks);
  }, [isOpen, device]);

  useEffect(() => {
    const input = folderUploadRef.current;
    if (!input) return;

    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
  }, []);

  const appendFiles = (incomingFiles: FileWithPreview[]) => {
    if (incomingFiles.length === 0) return;

    setFiles((prev) => [...prev, ...incomingFiles]);
    setFolderNames((prev) =>
      dedupeFolderNames([
        ...prev,
        ...incomingFiles.map((file) => file.folderName),
      ]),
    );
  };

  const createFileWithPreview = (
    file: File,
    folderName: string | null = null,
  ): Promise<FileWithPreview> =>
    new Promise((resolve) => {
      const normalizedFolderName = normalizeFolderName(folderName);
      if (isImageFile(file.type, file.name)) {
        const reader = new FileReader();
        reader.onload = (event) => {
          resolve({
            fileName: file.name,
            filePath: null,
            fileType: file.type || null,
            folderName: normalizedFolderName,
            accessToken: null,
            preview: (event.target?.result as string) ?? null,
          });
        };
        reader.onerror = () => {
          resolve({
            fileName: file.name,
            filePath: null,
            fileType: file.type || null,
            folderName: normalizedFolderName,
            accessToken: null,
            preview: null,
          });
        };
        reader.readAsDataURL(file);
        return;
      }

      resolve({
        fileName: file.name,
        filePath: null,
        fileType: file.type || null,
        folderName: normalizedFolderName,
        accessToken: null,
        preview: null,
      });
    });

  useEffect(() => {
    const handler = (payload: any) => {
      if (!Array.isArray(payload)) return;

      const normalized = payload
        .map((p) => ({
          fileName: String(p?.fileName ?? ""),
          filePath: p?.filePath ?? null,
          fileType: p?.fileType ?? null,
          folderName: normalizeFolderName(
            p?.folderName ?? p?.FolderName ?? null,
          ),
          accessToken: p?.accessToken ?? null,
          preview: null,
        }))
        .filter((p) => Boolean(p.fileName));

      appendFiles(normalized);

      normalized.forEach((file) => {
        if (file.filePath) {
          void sendBridgeCommand("request_file_preview", {
            filePath: file.filePath,
            fileName: file.fileName,
          });
        }
      });
    };

    return subscribeNativeEvent("picked_device_files", handler);
  }, []);

  useEffect(() => {
    const handler = (payload: any) => {
      if (!payload?.fileName || !payload?.previewData) return;

      setFiles((prev) =>
        prev.map((file) =>
          file.fileName === payload.fileName
            ? { ...file, preview: payload.previewData }
            : file,
        ),
      );
    };

    return subscribeNativeEvent("file_preview_data", handler);
  }, []);

  const isImageFile = (fileType: string | null, fileName: string): boolean => {
    if (fileType?.startsWith("image/")) return true;
    const imageExtensions = [
      ".png",
      ".jpg",
      ".jpeg",
      ".gif",
      ".webp",
      ".svg",
      ".bmp",
      ".ico",
    ];
    const ext = fileName.toLowerCase().slice(fileName.lastIndexOf("."));
    return imageExtensions.includes(ext);
  };

  const getFileIcon = (fileType: string | null) => {
    if (!fileType) return <File size={32} className="text-neutral-400" />;
    if (fileType.startsWith("image/")) {
      return <FileImage size={32} className="text-blue-400" />;
    }
    if (fileType.includes("pdf")) {
      return <FileText size={32} className="text-red-400" />;
    }
    return <File size={32} className="text-neutral-400" />;
  };

  const addTag = () => {
    const trimmed = newTag.trim();
    if (!trimmed) return;
    setFormData((p) => ({ ...p, tags: [...p.tags, trimmed] }));
    setNewTag("");
  };

  const removeTag = (tag: string) =>
    setFormData((p) => ({ ...p, tags: p.tags.filter((t) => t !== tag) }));

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextFiles = Array.from(e.target.files ?? []);
    if (nextFiles.length === 0) return;

    appendFiles(await Promise.all(nextFiles.map((file) => createFileWithPreview(file))));
    e.target.value = "";
  };

  const handleFolderImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextFiles = Array.from(e.target.files ?? []) as BrowserFileWithPath[];
    if (nextFiles.length === 0) return;

    const importedFiles = await Promise.all(
      nextFiles.map((file) =>
        createFileWithPreview(file, getRelativeFolderPath(file.webkitRelativePath)),
      ),
    );

    appendFiles(importedFiles);
    e.target.value = "";
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const updateFileFolder = (index: number, folderName: string | null) => {
    const normalizedFolderName = normalizeFolderName(folderName);
    setFiles((prev) =>
      prev.map((file, fileIndex) =>
        fileIndex === index ? { ...file, folderName: normalizedFolderName } : file,
      ),
    );

    if (normalizedFolderName) {
      setFolderNames((prev) => dedupeFolderNames([...prev, normalizedFolderName]));
    }
  };

  const addFolder = () => {
    const normalized = normalizeFolderName(newFolderName);
    if (!normalized) return;

    setFolderNames((prev) => dedupeFolderNames([...prev, normalized]));
    setNewFolderName("");
  };

  const requestHostFilePick = () => {
    void sendBridgeCommand("pick_device_files", {
      deviceName: formData.name || null,
    });
  };

  const requestHostFolderPick = () => {
    void sendBridgeCommand("pick_device_folder", {
      deviceName: formData.name || null,
    });
  };

  const addExternalLink = () => {
    if (!newLinkUrl.trim()) return;
    setLinks((prev) => [
      ...prev,
      { label: newLinkLabel || "Link", url: newLinkUrl },
    ]);
    setNewLinkLabel("");
    setNewLinkUrl("");
  };

  const removeExternalLink = (index: number) => {
    setLinks((prev) => prev.filter((_, i) => i !== index));
  };

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >,
  ) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleClose = () => {
    setPopup(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const d = normalizeIncoming(device);
    if (!d.id) {
      setPopup({
        title: "Update failed",
        message: "This device has no id to update.",
        actions: [
          {
            label: "OK",
            variant: "primary",
            onClick: () => setPopup(null),
          },
        ],
      });
      return;
    }

    const allFiles = datasheetFile
      ? [...files, { ...datasheetFile, isDatasheet: true }]
      : files;
    const nextFolderNames = dedupeFolderNames([
      ...folderNames,
      ...allFiles.map((file) => file.folderName),
    ]);

    const payload = {
      Id: d.id,
      ...formData,
      tags: withIconTag(formData.tags, iconKey),
      files: allFiles.map(({ preview, ...file }) => file),
      folderNames: nextFolderNames,
      externalLinks: links.map((l) => ({
        title: l.label || "Link",
        url: l.url,
      })),
    };

    const now = new Date().toISOString();
    const deviceSummary: DeviceSummary = {
      id: d.id,
      name: formData.name,
      manufacturer: formData.manufacturer,
      modelNumber: formData.modelNumber || null,
      tags: withIconTag(formData.tags, iconKey),
      isFavorite: formData.isFavorite,
      description: formData.description || null,
      markdownNotes: (device?.markdownNotes ??
        device?.MarkdownNotes ??
        null) as any,
      createdAt: String(device?.createdAt ?? device?.CreatedAt ?? now),
      updatedAt: now,
    };

    dispatch(deviceUpserted(deviceSummary));

    // Update details view optimistically.
    const updatedDevice = {
      ...(typeof device === "object" && device ? device : null),
      ...formData,
      id: d.id,
      tags: withIconTag(formData.tags, iconKey),
      files: allFiles.map(({ preview, ...file }) => file),
      folderNames: nextFolderNames,
      externalLinks: links.map((l) => ({
        title: l.label || "Link",
        url: l.url,
      })),
    };

    onUpdate(updatedDevice);

    if (isNativeHostAvailable()) {
      void sendBridgeCommand("update_device", payload);
    }

    setPopup({
      title: "Device updated",
      message: "Device updated!",
      actions: [
        {
          label: "OK",
          variant: "primary",
          onClick: () => {
            setPopup(null);
            handleClose();
          },
        },
      ],
    });
  };

  if (!isOpen) return null;

  return (
    <div
      data-modal="true"
      className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 shadow-xl overflow-y-auto max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <PopupDialog
          isOpen={Boolean(popup)}
          title={popup?.title}
          message={popup?.message ?? ""}
          actions={popup?.actions ?? []}
          onClose={() => setPopup(null)}
        />
        <div className="sticky top-0 bg-white dark:bg-neutral-900 px-6 py-4 border-b border-neutral-300 dark:border-neutral-800 flex items-center justify-between">
          <h1 className="text-xl font-semibold">Edit Device</h1>
          <button
            className="p-2 rounded-xl bg-neutral-200 dark:bg-neutral-800"
            onClick={handleClose}
            type="button"
          >
            <X />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-10">
          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-blue-600">
              Basic Information
            </h2>

            <div className="space-y-2">
              <label>Name *</label>
              <input
                name="name"
                required
                className={inputBase}
                value={formData.name}
                onChange={handleChange}
              />
            </div>

            <div className="space-y-2">
              <label>Icon</label>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Pick an icon to display for this device.
              </p>

              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                <button
                  type="button"
                  onClick={() => setIconKey("")}
                  className={`rounded-xl border p-2 text-xs transition text-center bg-neutral-100 dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 ${
                    iconKey === "" ? "ring-2 ring-blue-500" : ""
                  }`}
                >
                  Default
                </button>

                {ICON_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setIconKey(key)}
                    className={`rounded-xl border p-2 transition bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex flex-col items-center gap-1 ${
                      iconKey === key ? "ring-2 ring-blue-500" : ""
                    }`}
                    aria-label={`Select ${key} icon`}
                  >
                    <img
                      src={getIconImage(key)}
                      alt={key}
                      className="h-8 w-8"
                    />
                    <span className="text-[11px] text-neutral-600 dark:text-neutral-300">
                      {key}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label>Manufacturer</label>
              <input
                name="manufacturer"
                className={inputBase}
                value={formData.manufacturer}
                onChange={handleChange}
              />
            </div>

            <div className="space-y-2">
              <label>Model Number</label>
              <input
                name="modelNumber"
                className={inputBase}
                value={formData.modelNumber}
                onChange={handleChange}
              />
            </div>

            <div className="space-y-2">
              <label>Tags</label>

              <div className="flex gap-2">
                <input
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  className={inputBase}
                  placeholder="Add tag..."
                />
                <button
                  type="button"
                  onClick={addTag}
                  className="px-4 bg-blue-600 text-white rounded-xl"
                >
                  Add
                </button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {formData.tags.map((t) => (
                  <div
                    key={t}
                    className={`px-3 py-1 rounded-xl flex items-center gap-2 border-2 ${
                      tagColorsByTag[t]?.lightBorder ?? "border-neutral-300"
                    } ${
                      tagColorsByTag[t]?.darkBorder ?? "dark:border-neutral-600"
                    } ${tagColorsByTag[t]?.lightBg ?? "bg-neutral-50"} ${
                      tagColorsByTag[t]?.lightText ?? "text-neutral-900"
                    } ${tagColorsByTag[t]?.darkBg ?? "dark:bg-neutral-800"} ${
                      tagColorsByTag[t]?.darkText ?? "dark:text-neutral-100"
                    }`}
                  >
                    {t}
                    <button
                      type="button"
                      onClick={() => removeTag(t)}
                      className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-6 pt-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="isFavorite"
                  checked={formData.isFavorite}
                  onChange={handleChange}
                />
                Favorite
              </label>
            </div>

            {formData.hasDatasheet && (
              <div className="space-y-2 mt-4 p-4 bg-neutral-50 dark:bg-neutral-800/50 rounded-xl border border-neutral-200 dark:border-neutral-700">
                <label className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                  Upload Datasheet
                </label>
                {datasheetFile ? (
                  <div className="flex items-center gap-3 p-3 bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">
                    <FileText size={24} className="text-blue-500" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                        {datasheetFile.fileName}
                      </p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        {datasheetFile.fileType || "Document"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDatasheetFile(null)}
                      className="p-1.5 rounded-lg bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/50 transition"
                    >
                      <Trash size={16} />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <label className="flex-1 cursor-pointer">
                      <div className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-neutral-300 dark:border-neutral-600 hover:border-blue-500 dark:hover:border-blue-500 transition text-neutral-600 dark:text-neutral-400 hover:text-blue-600 dark:hover:text-blue-400">
                        <FileText size={20} />
                        <span className="text-sm font-medium">
                          Choose datasheet file
                        </span>
                      </div>
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setDatasheetFile({
                              fileName: file.name,
                              filePath: null,
                              fileType: file.type || null,
                              folderName: null,
                              accessToken: null,
                              preview: null,
                            });
                          }
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-blue-600">Overview</h2>

            <div className="space-y-2">
              <label>Description</label>
              <textarea
                name="description"
                rows={4}
                className={inputBase + " resize-y"}
                value={formData.description}
                onChange={handleChange}
              />
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-blue-600">Files</h2>

            {files.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPreview(!showPreview)}
                className="px-3 py-1 text-sm bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-300 rounded-lg hover:bg-blue-200 dark:hover:bg-blue-800 transition"
              >
                {showPreview ? "Hide Preview" : "Preview"}
              </button>
            )}

            {showPreview && files.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 p-3 bg-neutral-50 dark:bg-neutral-800/50 rounded-xl border border-neutral-200 dark:border-neutral-700">
                {files.map((file, index) => (
                  <div
                    key={index}
                    className="flex flex-col items-center gap-2 p-2 bg-white dark:bg-neutral-700 rounded-lg border border-neutral-200 dark:border-neutral-600"
                  >
                    {file.preview ? (
                      <img
                        src={file.preview}
                        alt={file.fileName}
                        className="max-w-full max-h-24 rounded object-contain"
                      />
                    ) : (
                      <div className="w-24 h-24 flex items-center justify-center bg-neutral-100 dark:bg-neutral-600 rounded">
                        {getFileIcon(file.fileType ?? null)}
                      </div>
                    )}
                    <p className="text-xs text-center text-neutral-600 dark:text-neutral-300 truncate w-full px-1">
                      {file.fileName}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <label>Folders</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  className={inputBase}
                  placeholder="Create a folder name"
                />
                <button
                  type="button"
                  onClick={addFolder}
                  className="px-4 py-2 bg-neutral-200 dark:bg-neutral-800 rounded-xl"
                >
                  Add folder
                </button>
              </div>
              {availableFolderNames.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {availableFolderNames.map((folder) => (
                    <span
                      key={folder}
                      className="px-3 py-1 text-sm rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200"
                    >
                      {folder}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-neutral-500 text-sm">
                  No folders created yet. Files will stay Unassigned until you choose one.
                </p>
              )}
            </div>

            <div className="space-y-2">
              {files.length === 0 && (
                <p className="text-neutral-500 text-sm">No files added.</p>
              )}

              {files.map((file, index) => (
                <div
                  key={index}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-3 py-3 bg-neutral-100 dark:bg-neutral-800 rounded-xl"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{file.fileName}</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Folder: {normalizeFolderName(file.folderName) ?? "Unassigned"}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 sm:w-auto">
                    <select
                      value={normalizeFolderName(file.folderName) ?? ""}
                      onChange={(e) => updateFileFolder(index, e.target.value || null)}
                      className="min-w-[170px] px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-sm"
                    >
                      <option value="">Unassigned</option>
                      {availableFolderNames.map((folder) => (
                        <option key={folder} value={folder}>
                          {folder}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => removeFile(index)}
                      className="text-red-500 hover:text-red-600 transition"
                      aria-label={`Remove ${file.fileName}`}
                    >
                      <Trash size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <input
                id="file-upload"
                type="file"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />
              <input
                ref={folderUploadRef}
                type="file"
                multiple
                onChange={handleFolderImport}
                className="hidden"
              />

              <div className="flex flex-wrap gap-2">
                {hasWebViewHost ? (
                  <button
                    type="button"
                    onClick={requestHostFilePick}
                    className="inline-flex items-center px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg cursor-pointer hover:bg-blue-700 transition"
                  >
                    Add files
                  </button>
                ) : (
                  <label
                    htmlFor="file-upload"
                    className="inline-flex items-center px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg cursor-pointer hover:bg-blue-700 transition"
                  >
                    Add files
                  </label>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (hasWebViewHost) {
                      requestHostFolderPick();
                      return;
                    }
                    folderUploadRef.current?.click();
                  }}
                  className="inline-flex items-center px-4 py-2 text-sm font-medium bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-lg hover:bg-neutral-300 dark:hover:bg-neutral-700 transition"
                >
                  Add folder
                </button>
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-blue-600">
              External Links
            </h2>

            <div className="space-y-2">
              <label>Link Label</label>
              <input
                value={newLinkLabel}
                onChange={(e) => setNewLinkLabel(e.target.value)}
                className={inputBase}
                placeholder="e.g., Manufacturer Page"
              />
            </div>

            <div className="space-y-2">
              <label>URL</label>
              <input
                value={newLinkUrl}
                onChange={(e) => setNewLinkUrl(e.target.value)}
                className={inputBase}
                placeholder="https://example.com"
              />
            </div>

            <button
              type="button"
              onClick={addExternalLink}
              className="px-4 py-2 bg-blue-600 text-white rounded-xl"
            >
              Add Link
            </button>

            <div className="space-y-2">
              {links.length === 0 && (
                <p className="text-neutral-500 text-sm">No links added.</p>
              )}

              {links.map((link, index) => (
                <div
                  key={index}
                  className="flex justify-between items-center px-3 py-2 bg-neutral-100 dark:bg-neutral-800 rounded-xl"
                >
                  <span className="text-sm">
                    {link.label} — <span className="underline">{link.url}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => removeExternalLink(index)}
                    className="text-red-500"
                  >
                    <Trash size={16} />
                  </button>
                </div>
              ))}
            </div>
          </section>

          <div className="flex justify-end gap-3 pt-4 border-t border-neutral-300 dark:border-neutral-800">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 bg-neutral-200 dark:bg-neutral-800 rounded-xl"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 bg-blue-600 text-white rounded-xl shadow"
            >
              {loading ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
