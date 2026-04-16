import { useEffect, useMemo, useRef, useState } from "react";
import { X, Trash, FileImage, FileText, File } from "lucide-react";
import type { CreateDeviceDto } from "../../api/dtos/CreateDeviceDto";
import { useAppDispatch, useAppSelector } from "../../state/hooks";
import { deviceUpserted } from "../../state/devicesSlice";
import type { DeviceSummary } from "../../models/DeviceSummary";
import { ICON_KEYS, getIconImage } from "../../utils/iconImages";
import { filterDisplayTags, withIconTag } from "../../utils/deviceIcon";
import { getDistinctTagColors } from "../DeviceCard/TagColors";
import { devicesSelectors } from "../../state/devicesSlice";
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

const initialFormData = {
  name: "",
  manufacturer: "",
  modelNumber: "",
  tags: [] as string[],
  isFavorite: false,
  hasDatasheet: false,
  description: "",
  markdownNotes: "",
  extractionMethod: "",
};

const AddDevice = ({ isOpen, onClose }: Props) => {
  const dispatch = useAppDispatch();
  const [loading] = useState(false);

  const inputBase =
    "w-full px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 " +
    "border border-neutral-300 dark:border-neutral-700 " +
    "text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 " +
    "focus:outline-none focus:ring-2 focus:ring-blue-500 transition";
  const checkboxClass = "h-4 w-4 accent-blue-600";

  const [formData, setFormData] = useState(initialFormData);
  const [popup, setPopup] = useState<PopupState | null>(null);

  const tagColorsByTag = useMemo(
    () => getDistinctTagColors(formData.tags),
    [formData.tags],
  );

  // Optional icon override stored as a hidden tag (__icon:<key>) so it persists without a schema change.
  const [iconKey, setIconKey] = useState<string>("");
  const [isIconPickerOpen, setIsIconPickerOpen] = useState(false);

  const [isTagDialogOpen, setIsTagDialogOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [tagSelection, setTagSelection] = useState<Set<string>>(
    () => new Set(),
  );

  // FILES + URLS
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

  // Reset form when modal closes
  const resetForm = () => {
    setFormData(initialFormData);
    setIconKey("");
    setIsIconPickerOpen(false);
    setIsTagDialogOpen(false);
    setTagSearch("");
    setTagDraft("");
    setTagSelection(new Set());
    setFiles([]);
    setDatasheetFile(null);
    setShowPreview(false);
    setFolderNames([]);
    setNewFolderName("");
    setNewLinkLabel("");
    setNewLinkUrl("");
    setLinks([]);
  };

  const handleClose = () => {
    setPopup(null);
    resetForm();
    onClose();
  };

  const hasWebViewHost = useMemo(() => isNativeHostAvailable(), []);

  const devices = useAppSelector(devicesSelectors.selectAll);
  const availableTags = useMemo(() => {
    const tags = new Set<string>();
    devices.forEach((d) => {
      filterDisplayTags(d.tags ?? []).forEach((tag) => tags.add(tag));
    });
    return Array.from(tags).sort((a, b) => a.localeCompare(b));
  }, [devices]);

  const availableFolderNames = useMemo(
    () =>
      dedupeFolderNames([
        ...folderNames,
        ...files.map((file) => file.folderName),
        datasheetFile?.folderName,
      ]),
    [datasheetFile?.folderName, files, folderNames],
  );

  const isImageFile = (fileType: string | null, fileName: string): boolean => {
    if (fileType?.startsWith("image/")) return true;

    // Fallback: check file extension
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

      // Expected payload from WinUI: [{ fileName, filePath, fileType }]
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

      // Request preview data from host for ALL files (host can decide what to preview)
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

  // Handle preview data from host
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

  const removeTag = (tag: string) =>
    setFormData((p) => ({ ...p, tags: p.tags.filter((t) => t !== tag) }));

  const openTagDialog = () => {
    setTagSearch("");
    setTagDraft("");
    setTagSelection(new Set(formData.tags));
    setIsTagDialogOpen(true);
  };

  const toggleTagSelection = (tag: string) => {
    setTagSelection((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  };

  const addDraftTag = () => {
    const trimmed = tagDraft.trim();
    if (!trimmed) return;
    setTagSelection((prev) => new Set(prev).add(trimmed));
    setTagDraft("");
  };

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
    // WinUI will open a native file picker, copy files into app storage,
    // then return stored file paths via `picked_device_files`.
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Combine regular files with datasheet if present
    const allFiles = datasheetFile
      ? [...files, { ...datasheetFile, isDatasheet: true }]
      : files;
    const nextFolderNames = dedupeFolderNames([
      ...folderNames,
      ...allFiles.map((file) => file.folderName),
    ]);

    const deviceId = crypto.randomUUID();
    const payload: CreateDeviceDto = {
      id: deviceId,
      ...formData,
      tags: withIconTag(formData.tags, iconKey),
      // WebView2 bridge sends metadata only; host owns persistence/storage.
      // Filter out preview data before sending
      files: allFiles.map(({ preview, ...file }) => file),
      folderNames: nextFolderNames,
      externalLinks: links.map((l) => ({
        title: l.label || "Link",
        url: l.url,
      })),
    };

    console.log("FINAL DEVICE PAYLOAD:", payload);

    // Create a DeviceSummary to add to Redux store
    const now = new Date().toISOString();
    const deviceSummary: DeviceSummary = {
      id: deviceId,
      name: formData.name,
      manufacturer: formData.manufacturer,
      modelNumber: formData.modelNumber || null,
      tags: withIconTag(formData.tags, iconKey),
      isFavorite: formData.isFavorite,
      description: formData.description || null,
      markdownNotes: formData.markdownNotes || null,
      createdAt: now,
      updatedAt: now,
    };

    console.log("DEVICE SUMMARY FOR REDUX:", deviceSummary);
    console.log("MARKDOWN NOTES VALUE:", formData.markdownNotes);

    // Add device to Redux store so it appears in the list
    dispatch(deviceUpserted(deviceSummary));

    // Notify host application via WebView bridge
    void sendBridgeCommand("add_device", payload);

    setPopup({
      title: "Device saved",
      message: "Device saved!",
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
        {/* HEADER */}
        <div className="sticky top-0 bg-white dark:bg-neutral-900 px-6 py-4 border-b border-neutral-300 dark:border-neutral-800 flex items-center justify-between">
          <h1 className="text-xl font-semibold">Add Device</h1>
          <button
            className="p-2 rounded-xl bg-neutral-200 dark:bg-neutral-800"
            onClick={handleClose}
          >
            <X />
          </button>
        </div>

        {/* FORM CONTENT */}
        <form onSubmit={handleSubmit} className="p-6 space-y-10">
          {/* BASIC INFO */}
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

            {/* ICON PICKER */}
            <div className="space-y-2">
              <label>Icon</label>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Pick an icon to display for this device.
              </p>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsIconPickerOpen(true)}
                  className="px-4 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-700 transition"
                >
                  Choose icon
                </button>

                <div className="flex items-center gap-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-3 py-2">
                  {iconKey ? (
                    <>
                      <img
                        src={getIconImage(iconKey)}
                        alt={iconKey}
                        className="h-6 w-6"
                      />
                      <span className="text-sm text-neutral-700 dark:text-neutral-300">
                        {iconKey}
                      </span>
                    </>
                  ) : (
                    <span className="text-sm text-neutral-500 dark:text-neutral-400">
                      Default
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Manufacturer */}
            <div className="space-y-2">
              <label>Manufacturer</label>
              <input
                name="manufacturer"
                className={inputBase}
                value={formData.manufacturer}
                onChange={handleChange}
              />
            </div>

            {/* Model Number */}
            <div className="space-y-2">
              <label>Model Number</label>
              <input
                name="modelNumber"
                className={inputBase}
                value={formData.modelNumber}
                onChange={handleChange}
              />
            </div>

            {/* TAGS */}
            <div className="space-y-2">
              <label>Tags</label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openTagDialog}
                  className="px-4 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-700 transition"
                >
                  Choose tags
                </button>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  {formData.tags.length} selected
                </div>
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
                      onClick={() => removeTag(t)}
                      className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* FAVORITE / DATASHEET */}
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

            {/* Datasheet Upload - shown when hasDatasheet is checked */}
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

          {/* OVERVIEW */}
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

          {/* FILES */}
          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-blue-600">Files</h2>

            {/* Preview Button */}
            {files.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPreview(!showPreview)}
                className="px-3 py-1 text-sm bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-300 rounded-lg hover:bg-blue-200 dark:hover:bg-blue-800 transition"
              >
                {showPreview ? "Hide Preview" : "Preview"}
              </button>
            )}

            {/* Preview Grid */}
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

            {/* File List */}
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

            {/* Upload Button */}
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
                    className="inline-flex items-center px-4 py-2 text-sm font-medium
                     bg-blue-600 text-white rounded-lg cursor-pointer
                     hover:bg-blue-700 transition"
                  >
                    Add files
                  </button>
                ) : (
                  <label
                    htmlFor="file-upload"
                    className="inline-flex items-center px-4 py-2 text-sm font-medium
                     bg-blue-600 text-white rounded-lg cursor-pointer
                     hover:bg-blue-700 transition"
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

          {/* EXTERNAL LINKS */}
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
                    onClick={() => removeExternalLink(index)}
                    className="text-red-500"
                  >
                    <Trash size={16} />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* ACTIONS */}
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
              {loading ? "Saving..." : "Add Device"}
            </button>
          </div>
        </form>
      </div>

      {isIconPickerOpen ? (
        <div
          data-modal="true"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center"
          onClick={() => setIsIconPickerOpen(false)}
        >
          <div className="absolute inset-0 bg-black/40" />
          <div
            className="relative w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xl shadow-black/20 p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  Select an icon
                </h4>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                  Choose an icon for this device.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsIconPickerOpen(false)}
                className="h-9 w-9 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
                aria-label="Close"
              >
                X
              </button>
            </div>

            <div className="mt-4 grid grid-cols-4 sm:grid-cols-6 gap-2">
              <button
                type="button"
                onClick={() => {
                  setIconKey("");
                  setIsIconPickerOpen(false);
                }}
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
                  onClick={() => {
                    setIconKey(key);
                    setIsIconPickerOpen(false);
                  }}
                  className={`rounded-xl border p-2 transition bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex flex-col items-center gap-1 ${
                    iconKey === key ? "ring-2 ring-blue-500" : ""
                  }`}
                  aria-label={`Select ${key} icon`}
                >
                  <img src={getIconImage(key)} alt={key} className="h-8 w-8" />
                  <span className="text-[11px] text-neutral-600 dark:text-neutral-300">
                    {key}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {isTagDialogOpen ? (
        <div
          data-modal="true"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center"
          onClick={() => setIsTagDialogOpen(false)}
        >
          <div className="absolute inset-0 bg-black/40" />
          <div
            className="relative w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xl shadow-black/20 p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  Select tags
                </h4>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                  Choose existing tags or create a new one.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTagDialogOpen(false)}
                className="h-9 w-9 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
                aria-label="Close"
              >
                X
              </button>
            </div>

            <div className="mt-4 flex flex-col sm:flex-row gap-2">
              <input
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
                placeholder="Search tags..."
                className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100"
              />
              <div className="flex items-center gap-2">
                <input
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  placeholder="New tag"
                  className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100"
                />
                <button
                  type="button"
                  onClick={addDraftTag}
                  className="px-3 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="mt-4 max-h-[45vh] overflow-auto rounded-2xl border border-neutral-200 dark:border-neutral-800">
              {availableTags
                .filter((tag) =>
                  tag.toLowerCase().includes(tagSearch.trim().toLowerCase()),
                )
                .map((tag) => {
                  const checked = tagSelection.has(tag);
                  return (
                    <label
                      key={tag}
                      className="flex items-center gap-3 p-3 border-b border-neutral-200 dark:border-neutral-800 last:border-b-0 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        className={checkboxClass}
                        checked={checked}
                        onChange={() => toggleTagSelection(tag)}
                      />
                      <span className="text-sm text-neutral-800 dark:text-neutral-200">
                        {tag}
                      </span>
                    </label>
                  );
                })}
              {availableTags.length === 0 && (
                <div className="p-4 text-sm text-neutral-600 dark:text-neutral-400">
                  No tags yet. Create a new tag above.
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <div className="text-xs text-neutral-500 dark:text-neutral-400">
                Selected: {tagSelection.size}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsTagDialogOpen(false);
                    setTagSearch("");
                    setTagDraft("");
                  }}
                  className="px-3 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormData((p) => ({
                      ...p,
                      tags: Array.from(tagSelection),
                    }));
                    setIsTagDialogOpen(false);
                  }}
                  className="px-3 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default AddDevice;
