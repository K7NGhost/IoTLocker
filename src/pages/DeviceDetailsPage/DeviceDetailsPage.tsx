import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Star,
  Package,
  Edit,
  Trash2,
  Link,
  FileText,
} from "lucide-react";
import { useNavigate, useLocation, useParams } from "react-router-dom";
import EditDevice from "../../components/EditDevice/EditDevice";
import HyperMdNoteDialog from "../../components/MarkdownEditor/HyperMdNoteDialog";
import MarkdownPreview from "../../components/Markdown/MarkdownPreview";
import { getTagColor } from "../../components/DeviceCard/TagColors";
import PopupDialog from "../../components/PopupDialog/PopupDialog";
import type { PopupAction } from "../../components/PopupDialog/PopupDialog";
import {
  isNativeHostAvailable,
  sendBridgeCommand,
  subscribeNativeEvent,
} from "../../utils/nativeBridge";
import { getAttachmentUrl } from "../../utils/attachmentUrl";
import { useAppSelector } from "../../state/hooks";
import type { RootState } from "../../state/store";
import { recordLastViewed } from "../../utils/lastViewed";
import { filterDisplayTags } from "../../utils/deviceIcon";

type PopupState = {
  title?: string;
  message: string;
  actions: PopupAction[];
};

const DeviceDetailsPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();

  // Get device data from navigation state or use sample data as fallback
  const passedDevice = location.state?.device;
  const passedIsFavorite = location.state?.isFavorite || false;
  const [isFavorite, setIsFavorite] = useState(passedIsFavorite);

  // Sample device data as fallback - would come from API in real app
  const sampleDevice = {
    name: "ESP32 Dev Board",
    manufacturer: "Espressif",
    category: "WiFi",
    description:
      "Powerful WiFi + BLE microcontroller ideal for IoT, sensors, and embedded systems.",
    tags: ["WiFi", "BLE", "dual-core", "XTensa"],
    isFavorite: false,
    hasDatasheet: true,
    modelNumber: "ESP32-WROOM-32",
    markdownNotes:
      "# ESP32 Notes\n\nPrimary development board for IoT projects.",
    extractionMethod: "Manual",
    files: [] as any[],
    externalLinks: [] as any[],
    relatedDevices: [] as any[],
    folderNames: [] as any[],
  };

  // Source of truth is the URL param when available.
  const routeDeviceId = (params.deviceId ?? "").trim();
  const navDeviceId = (
    (passedDevice as any)?.id ??
    (passedDevice as any)?.Id ??
    ""
  )
    .toString()
    .trim();

  // Prefer navigation state's id (usually a real DB id) over the URL param.
  // Several parts of the app historically used device.name in the URL.
  const effectiveDeviceId = navDeviceId || routeDeviceId;
  // Merge passed device data with sample data structure, filling in missing fields
  const initialDevice = passedDevice
    ? {
        ...sampleDevice,
        ...passedDevice,
        id: (passedDevice.id ?? passedDevice.Id ?? effectiveDeviceId) as any,
        markdownNotes:
          (passedDevice.markdownNotes ?? passedDevice.MarkdownNotes) || null,
        extractionMethod:
          (passedDevice.extractionMethod ?? passedDevice.ExtractionMethod) ||
          "Manual",
        files: passedDevice.files ?? passedDevice.Files ?? [],
        externalLinks:
          passedDevice.externalLinks ?? passedDevice.ExternalLinks ?? [],
        relatedDevices:
          passedDevice.relatedDevices ?? passedDevice.RelatedDevices ?? [],
        tags: passedDevice.tags ?? passedDevice.Tags ?? sampleDevice.tags,
      }
    : { ...sampleDevice, id: effectiveDeviceId };

  const [device, setDevice] = useState(initialDevice);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isAddRelationshipOpen, setIsAddRelationshipOpen] = useState(false);
  const [isEditNoteOpen, setIsEditNoteOpen] = useState(false);
  const [popup, setPopup] = useState<PopupState | null>(null);
  const [relationshipSearch, setRelationshipSearch] = useState("");
  const [selectedRelatedDeviceId, setSelectedRelatedDeviceId] = useState("");
  const [fileFolders, setFileFolders] = useState<string[]>([]);
  const [fileMenu, setFileMenu] = useState<{
    x: number;
    y: number;
    fileIndex: number;
  } | null>(null);
  const [folderMenu, setFolderMenu] = useState<{
    x: number;
    y: number;
    folderName: string;
  } | null>(null);
  const [openFolders, setOpenFolders] = useState<Set<string>>(
    () => new Set([""]),
  );
  const [isFolderDialogOpen, setIsFolderDialogOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [isMoveFilesDialogOpen, setIsMoveFilesDialogOpen] = useState(false);
  const [moveTargetFolder, setMoveTargetFolder] = useState("");
  const [moveSelection, setMoveSelection] = useState<Set<number>>(
    () => new Set(),
  );
  const [moveSearch, setMoveSearch] = useState("");
  const [moveTypeFilter, setMoveTypeFilter] = useState("all");
  const openFoldersLoadedRef = useRef(false);
  const suppressOpenFoldersSaveRef = useRef(false);
  const loadedOpenFoldersRef = useRef<string[] | null>(null);
  const folderListLoadedRef = useRef(false);
  const suppressFolderListSaveRef = useRef(false);
  const loadedFolderListRef = useRef<string[] | null>(null);
  const deviceSnapshotRef = useRef(device);

  useEffect(() => {
    deviceSnapshotRef.current = device;
  }, [device]);

  const currentDeviceId = ((device as any)?.id ?? (device as any)?.Id) as
    | string
    | undefined;
  const storageDeviceId = (currentDeviceId ?? "").trim();
  const effectiveStorageId = (effectiveDeviceId ?? "").trim();
  const deviceNameKeySeed = ((device as any)?.name ?? "").trim();
  const folderIdentitySeeds = useMemo(() => {
    const seeds = [
      storageDeviceId,
      navDeviceId,
      routeDeviceId,
      effectiveStorageId,
      deviceNameKeySeed,
    ]
      .map((seed) => (seed ?? "").trim())
      .filter((seed) => seed.length > 0);
    return seeds.filter((seed, index) => seeds.indexOf(seed) === index);
  }, [
    storageDeviceId,
    navDeviceId,
    routeDeviceId,
    effectiveStorageId,
    deviceNameKeySeed,
  ]);
  const openFolderStorageKeys = useMemo(
    () =>
      folderIdentitySeeds.map((seed) => `iotlocker.fileFolders.open.${seed}`),
    [folderIdentitySeeds],
  );
  const folderStorageKeys = useMemo(
    () =>
      folderIdentitySeeds.map((seed) => `iotlocker.fileFolders.list.${seed}`),
    [folderIdentitySeeds],
  );

  const sanitizeFolderList = useCallback((input: unknown): string[] => {
    if (!Array.isArray(input)) return [];
    const cleaned = input
      .map((name) => (typeof name === "string" ? name.trim() : ""))
      .filter((name) => name.length > 0);
    return Array.from(new Set(cleaned)).sort((a, b) => a.localeCompare(b));
  }, []);

  const deriveCanonicalFolderNames = useCallback(
    (filesInput: unknown, folderNamesInput: unknown): string[] => {
      const fileFolderNames = Array.isArray(filesInput)
        ? filesInput.map((file: any) => file?.folderName ?? file?.FolderName ?? "")
        : [];
      const explicitFolderNames = Array.isArray(folderNamesInput)
        ? folderNamesInput
        : [];
      return sanitizeFolderList([...explicitFolderNames, ...fileFolderNames]);
    },
    [sanitizeFolderList],
  );

  const deviceFolderNames = useMemo(
    () =>
      deriveCanonicalFolderNames(
        (device as any)?.files ?? (device as any)?.Files ?? [],
        (device as any)?.folderNames ?? (device as any)?.FolderNames ?? [],
      ),
    [deriveCanonicalFolderNames, device],
  );

  const devicesReal = useAppSelector((state: RootState) => state.devices.real);
  const devicesTest = useAppSelector((state: RootState) => state.devices.test);

  // Prefer the WinUI-backed collection if present; otherwise fall back to test.
  const deviceOptions = useMemo(() => {
    const source = devicesReal.ids.length > 0 ? devicesReal : devicesTest;
    return source.ids
      .map((id) => source.entities[id as string])
      .filter(Boolean);
  }, [devicesReal, devicesTest]);

  const selectableDevices = useMemo(() => {
    const id = (currentDeviceId ?? "").trim();
    return deviceOptions
      .filter((d: any) => (d?.id ?? "") !== id)
      .sort((a: any, b: any) =>
        String(a?.name ?? "").localeCompare(String(b?.name ?? "")),
      );
  }, [deviceOptions, currentDeviceId]);

  const filteredSelectableDevices = useMemo(() => {
    const q = relationshipSearch.trim().toLowerCase();
    if (!q) return selectableDevices;

    return selectableDevices.filter((d: any) => {
      const hay = [d?.name, d?.manufacturer, d?.modelNumber]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [relationshipSearch, selectableDevices]);

  const applyDevicePayload = useCallback(
    (payload: any) => {
      const payloadId = (payload?.id ?? payload?.Id) as string | undefined;
      if (!payloadId || payloadId !== effectiveDeviceId) return;

      recordLastViewed(payloadId);

      setDevice((prev: any) => {
        const nextFiles = payload?.files ?? payload?.Files ?? prev.files;
        const nextFolderNames = deriveCanonicalFolderNames(
          nextFiles,
          payload?.folderNames ?? payload?.FolderNames ?? prev.folderNames,
        );

        return {
          ...prev,
          ...payload,
          tags: payload?.tags ?? payload?.Tags ?? prev.tags,
          files: nextFiles,
          folderNames: nextFolderNames,
          externalLinks:
            payload?.externalLinks ??
            payload?.ExternalLinks ??
            prev.externalLinks,
          relatedDevices:
            payload?.relatedDevices ??
            payload?.RelatedDevices ??
            prev.relatedDevices,
          markdownNotes:
            payload?.markdownNotes ??
            payload?.MarkdownNotes ??
            prev.markdownNotes,
          extractionMethod:
            payload?.extractionMethod ??
            payload?.ExtractionMethod ??
            prev.extractionMethod,
          modelNumber:
            payload?.modelNumber ?? payload?.ModelNumber ?? prev.modelNumber,
        };
      });
    },
    [deriveCanonicalFolderNames, effectiveDeviceId],
  );

  useEffect(() => {
    // When navigating between devices (e.g., clicking a relationship), React Router
    // reuses the same component instance. Reset state so we don't display stale data.
    setDevice((prev: any) => ({
      ...sampleDevice,
      ...((passedDevice as any) ?? {}),
      id: effectiveDeviceId,
      name: (passedDevice?.name ??
        passedDevice?.Name ??
        prev?.name ??
        sampleDevice.name) as any,
      manufacturer: (passedDevice?.manufacturer ??
        passedDevice?.Manufacturer ??
        prev?.manufacturer ??
        sampleDevice.manufacturer) as any,
      category: (passedDevice?.category ??
        passedDevice?.Category ??
        prev?.category ??
        sampleDevice.category) as any,
    }));

    if (!isNativeHostAvailable()) return;

    // Ensure the device list is available for relationship picking.
    void sendBridgeCommand("request_devices");

    const id = effectiveDeviceId;
    if (!id || id.trim().length === 0) return;

    // Track "last looked at" for the dashboard.
    recordLastViewed(id);

    const handler = (payload: any) => {
      applyDevicePayload(payload);
    };

    const unsubscribe = subscribeNativeEvent("device_details", handler);
    void sendBridgeCommand("request_device", { id });

    return unsubscribe;
  }, [effectiveDeviceId, passedDevice, applyDevicePayload]);

  useEffect(() => {
    openFoldersLoadedRef.current = false;
    suppressOpenFoldersSaveRef.current = false;
    loadedOpenFoldersRef.current = null;
    folderListLoadedRef.current = false;
    suppressFolderListSaveRef.current = false;
    loadedFolderListRef.current = null;
    setOpenFolders(new Set([""]));
    setFileFolders([]);
    setFileMenu(null);
  }, [effectiveDeviceId]);

  useEffect(() => {
    if (openFolderStorageKeys.length === 0) return;

    const parseList = (raw: string | null) => {
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed)
          ? parsed
              .map((name) => (typeof name === "string" ? name.trim() : ""))
              .filter((name) => name.length > 0 || name === "")
          : null;
      } catch {
        return null;
      }
    };

    openFoldersLoadedRef.current = false;
    suppressOpenFoldersSaveRef.current = false;
    loadedOpenFoldersRef.current = null;

    let sourceKey = openFolderStorageKeys[0] ?? "";
    let loaded: string[] | null = null;

    for (const key of openFolderStorageKeys) {
      const candidate = parseList(localStorage.getItem(key));
      if (candidate !== null) {
        loaded = candidate;
        sourceKey = key;
        break;
      }
    }

    if (loaded) {
      const next = new Set<string>([""]);
      loaded.forEach((name) => {
        if (typeof name === "string" && name.trim()) next.add(name.trim());
        if (name === "") next.add("");
      });
      setOpenFolders(next);
      openFoldersLoadedRef.current = true;
      suppressOpenFoldersSaveRef.current = true;
      loadedOpenFoldersRef.current = Array.from(next);

      openFolderStorageKeys.forEach((key) => {
        if (key === sourceKey) return;
        try {
          localStorage.setItem(key, JSON.stringify(Array.from(next)));
        } catch {
          // ignore storage errors
        }
      });
    } else {
      setOpenFolders(new Set([""]));
      openFoldersLoadedRef.current = true;
    }
  }, [openFolderStorageKeys]);

  useEffect(() => {
    if (!isNativeHostAvailable()) return;
    return subscribeNativeEvent("device_updated", applyDevicePayload);
  }, [applyDevicePayload]);

  useEffect(() => {
    if (folderStorageKeys.length === 0) return;

    const parseList = (raw: string | null) => {
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const cleaned = parsed
            .map((name) => (typeof name === "string" ? name.trim() : ""))
            .filter((name) => name.length > 0);
          return Array.from(new Set(cleaned)).sort((a, b) =>
            a.localeCompare(b),
          );
        }
      } catch {
        return null;
      }
      return null;
    };

    folderListLoadedRef.current = false;
    suppressFolderListSaveRef.current = false;
    loadedFolderListRef.current = null;

    const loadFromKey = (key: string) => {
      if (!key) return null;
      try {
        return parseList(localStorage.getItem(key));
      } catch {
        return null;
      }
    };

    let loadedList: string[] | null = null;
    let sourceKey = folderStorageKeys[0] ?? "";

    for (const key of folderStorageKeys) {
      const candidate = loadFromKey(key);
      if (candidate !== null) {
        loadedList = candidate;
        sourceKey = key;
        break;
      }
    }

    if (loadedList !== null) {
      setFileFolders(loadedList);
      loadedFolderListRef.current = loadedList;
      folderListLoadedRef.current = true;
      suppressFolderListSaveRef.current = true;

      folderStorageKeys.forEach((key) => {
        if (key === sourceKey) return;
        try {
          localStorage.setItem(key, JSON.stringify(loadedList));
        } catch {
          // ignore storage errors
        }
      });
    } else {
      setFileFolders([]);
      loadedFolderListRef.current = [];
      folderListLoadedRef.current = true;
    }
  }, [folderStorageKeys]);

  useEffect(() => {
    if (openFolderStorageKeys.length === 0) return;
    if (!openFoldersLoadedRef.current) return;

    if (suppressOpenFoldersSaveRef.current) {
      const loaded = loadedOpenFoldersRef.current;
      if (
        loaded &&
        loaded.length === openFolders.size &&
        loaded.every((name) => openFolders.has(name))
      ) {
        suppressOpenFoldersSaveRef.current = false;
        return;
      }
      suppressOpenFoldersSaveRef.current = false;
    }

    const serialized = JSON.stringify(Array.from(openFolders));
    try {
      openFolderStorageKeys.forEach((key) => {
        localStorage.setItem(key, serialized);
      });
      loadedOpenFoldersRef.current = Array.from(openFolders);
    } catch {
      // ignore storage errors
    }
  }, [openFolders, openFolderStorageKeys]);

  useEffect(() => {
    if (folderStorageKeys.length === 0) return;
    if (!folderListLoadedRef.current) return;

    if (suppressFolderListSaveRef.current) {
      const loaded = loadedFolderListRef.current;
      if (
        loaded &&
        loaded.length === fileFolders.length &&
        loaded.every((name, index) => name === fileFolders[index])
      ) {
        suppressFolderListSaveRef.current = false;
        return;
      }
      suppressFolderListSaveRef.current = false;
    }

    try {
      folderStorageKeys.forEach((key) => {
        localStorage.setItem(key, JSON.stringify(fileFolders));
      });
      loadedFolderListRef.current = fileFolders;
    } catch {
      // ignore storage errors
    }
  }, [fileFolders, folderStorageKeys]);

  const closePopup = () => setPopup(null);

  const handleOpenFile = (file: any) => {
    const filePath = (file?.filePath ?? file?.FilePath) as string | undefined;
    if (!filePath || filePath.trim().length === 0) return;

    if (isNativeHostAvailable()) {
      void sendBridgeCommand("open_file", { filePath });
      return;
    }

    const url = getAttachmentUrl(filePath);
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }

    setPopup({
      title: "Not available",
      message: "Opening files is only available in the desktop app.",
      actions: [
        {
          label: "OK",
          variant: "primary",
          onClick: closePopup,
        },
      ],
    });
  };

  const handleDelete = () => {
    const id = (device as any)?.id as string | undefined;
    if (!id || id.trim().length === 0) {
      setPopup({
        title: "Delete failed",
        message: "This device has no id to delete.",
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

    setPopup({
      title: "Delete device",
      message: `Are you sure you want to delete ${device.name}?`,
      actions: [
        {
          label: "Cancel",
          onClick: closePopup,
        },
        {
          label: "Delete",
          variant: "danger",
          onClick: () => {
            closePopup();
            if (isNativeHostAvailable()) {
              void sendBridgeCommand("delete_device", { id });
            } else {
              console.warn(
                "[DeviceDetailsPage] delete_device called without WebView2 host",
                { id },
              );
            }

            navigate(-1);
          },
        },
      ],
    });
  };

  const hasDescription = Boolean(
    device.description && String(device.description).trim().length > 0,
  );
  const hasModelNumber = Boolean(
    device.modelNumber && String(device.modelNumber).trim().length > 0,
  );
  const hasNotes = Boolean(
    device.markdownNotes && String(device.markdownNotes).trim().length > 0,
  );

  const handleSaveNote = (value: string) => {
    const markdownNotes = value?.length ? value : null;

    setDevice((prev: any) => ({
      ...prev,
      markdownNotes,
    }));

    const id = (currentDeviceId ?? "").trim();
    if (id && isNativeHostAvailable()) {
      void sendBridgeCommand("set_markdown_notes", { id, markdownNotes });
    }

    setIsEditNoteOpen(false);
  };

  const hasRelationships = Boolean(
    Array.isArray((device as any)?.relatedDevices) &&
    (device as any).relatedDevices.length > 0,
  );

  const handleAddRelationship = () => {
    const parentDeviceId = (currentDeviceId ?? "").trim();
    const relatedDeviceId = selectedRelatedDeviceId.trim();

    if (!parentDeviceId) {
      setPopup({
        title: "Cannot add relationship",
        message: "This device has no id to relate from.",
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

    if (!relatedDeviceId) return;

    if (!isNativeHostAvailable()) {
      setPopup({
        title: "Not available",
        message: "Adding relationships is only available in the desktop app.",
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

    void sendBridgeCommand("add_relationship", {
      parentDeviceId,
      relatedDeviceId,
      relationship: "Related Device",
    });

    // Reset UI; details will refresh via the existing device_details listener.
    setSelectedRelatedDeviceId("");
    setRelationshipSearch("");
    setIsAddRelationshipOpen(false);
  };

  const normalizedFiles = useMemo(() => {
    const files = Array.isArray((device as any)?.files)
      ? ((device as any).files as any[])
      : [];
    return files
      .map((file) => ({
        fileName: String(file?.fileName ?? file?.FileName ?? ""),
        filePath: (file?.filePath ?? file?.FilePath ?? null) as any,
        fileType: (file?.fileType ?? file?.FileType ?? null) as any,
        folderName: (file?.folderName ?? file?.FolderName ?? null) as any,
        accessToken: (file?.accessToken ?? file?.AccessToken ?? null) as any,
      }))
      .filter((file) => Boolean(file.fileName));
  }, [device]);

  const fileDerivedFolderNames = useMemo(
    () =>
      sanitizeFolderList(normalizedFiles.map((file) => file.folderName ?? "")),
    [normalizedFiles, sanitizeFolderList],
  );

  const effectiveFolderNames = useMemo(
    () =>
      sanitizeFolderList([...deviceFolderNames, ...fileDerivedFolderNames]),
    [deviceFolderNames, fileDerivedFolderNames, sanitizeFolderList],
  );

  useEffect(() => {
    if (!folderListLoadedRef.current) return;
    if (effectiveFolderNames.length === 0) return;
    if (
      effectiveFolderNames.length === fileFolders.length &&
      effectiveFolderNames.every((folder, index) => folder === fileFolders[index])
    ) {
      return;
    }
    setFileFolders(effectiveFolderNames);
  }, [effectiveFolderNames, fileFolders]);

  const fileTypeOptions = useMemo(
    () => [
      { key: "all", label: "All files", extensions: ["*"] },
      {
        key: "images",
        label: "Images",
        extensions: [".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".svg"],
      },
      { key: "pdf", label: "PDF", extensions: [".pdf"] },
      {
        key: "documents",
        label: "Documents",
        extensions: [".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"],
      },
      {
        key: "text",
        label: "Text",
        extensions: [
          ".txt",
          ".md",
          ".log",
          ".csv",
          ".json",
          ".xml",
          ".yml",
          ".yaml",
        ],
      },
      {
        key: "archives",
        label: "Archives",
        extensions: [".zip", ".rar", ".7z", ".tar", ".gz"],
      },
      {
        key: "audio",
        label: "Audio",
        extensions: [".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg"],
      },
      {
        key: "video",
        label: "Video",
        extensions: [".mp4", ".mov", ".avi", ".mkv", ".webm"],
      },
    ],
    [],
  );

  const fileEntries = useMemo(
    () =>
      normalizedFiles.map((file, index) => ({
        ...file,
        index,
      })),
    [normalizedFiles],
  );

  const unassignedEntries = useMemo(
    () =>
      fileEntries.filter(
        (entry) => String(entry.folderName ?? "").trim().length === 0,
      ),
    [fileEntries],
  );

  const folderBuckets = useMemo(() => {
    const buckets = new Map<string, typeof fileEntries>();
    const allowed = new Set(fileFolders.map((f) => f.trim()).filter(Boolean));
    fileEntries.forEach((entry) => {
      const raw = String(entry.folderName ?? "").trim();
      const key = raw.length === 0 ? "" : allowed.has(raw) ? raw : raw;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(entry);
    });
    return buckets;
  }, [fileEntries, fileFolders]);

  const folderOrder = useMemo(() => {
    const unique = Array.from(
      new Set(fileFolders.map((f) => f.trim()).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b));
    return ["", ...unique];
  }, [fileFolders]);

  useEffect(() => {
    if (!fileMenu) return;

    const close = () => setFileMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };

    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [fileMenu]);

  useEffect(() => {
    if (!folderMenu) return;

    const close = () => setFolderMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };

    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [folderMenu]);

  const createFolder = () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;

    const exists = fileFolders.some(
      (f) =>
        f.localeCompare(trimmed, undefined, { sensitivity: "accent" }) === 0,
    );
    if (exists) return;

    const nextFolders = [...fileFolders, trimmed].sort((a, b) =>
      a.localeCompare(b),
    );
    setFileFolders(nextFolders);
    setOpenFolders((prev) => new Set(prev).add(trimmed));
    setNewFolderName("");
    setIsFolderDialogOpen(false);

    const nextDevice = {
      ...(typeof deviceSnapshotRef.current === "object" &&
      deviceSnapshotRef.current
        ? deviceSnapshotRef.current
        : device),
      folderNames: nextFolders,
    };
    const payload = buildUpdatePayload(nextDevice);
    if (payload && isNativeHostAvailable()) {
      void sendBridgeCommand("update_device", payload);
    }
  };

  const toggleFolderOpen = (folderName: string) => {
    setOpenFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderName)) next.delete(folderName);
      else next.add(folderName);
      return next;
    });
  };

  const buildUpdatePayload = (nextDevice: any) => {
    const id = String(nextDevice?.id ?? nextDevice?.Id ?? "").trim();
    if (!id) return null;

    const tags = (nextDevice?.tags ?? nextDevice?.Tags ?? []) as any;
    const externalLinks = (nextDevice?.externalLinks ??
      nextDevice?.ExternalLinks ??
      (device as any)?.externalLinks ??
      (device as any)?.ExternalLinks ??
      []) as any[];
    const files = (nextDevice?.files ?? nextDevice?.Files ?? []) as any[];
    const folderNames = deriveCanonicalFolderNames(
      files,
      (nextDevice?.folderNames ??
        nextDevice?.FolderNames ??
        fileFolders) as any,
    );

    return {
      Id: id,
      name: String(nextDevice?.name ?? nextDevice?.Name ?? ""),
      manufacturer: String(
        nextDevice?.manufacturer ?? nextDevice?.Manufacturer ?? "",
      ),
      modelNumber: String(
        nextDevice?.modelNumber ?? nextDevice?.ModelNumber ?? "",
      ),
      tags: Array.isArray(tags) ? tags : [],
      isFavorite: Boolean(
        nextDevice?.isFavorite ?? nextDevice?.IsFavorite ?? false,
      ),
      hasDatasheet: Boolean(
        nextDevice?.hasDatasheet ?? nextDevice?.HasDatasheet ?? false,
      ),
      description: String(
        nextDevice?.description ?? nextDevice?.Description ?? "",
      ),
      markdownNotes:
        nextDevice?.markdownNotes ?? nextDevice?.MarkdownNotes ?? null,
      extractionMethod:
        nextDevice?.extractionMethod ?? nextDevice?.ExtractionMethod ?? null,
      folderNames,
      files: (Array.isArray(files) ? files : []).map((file) => ({
        fileName: String(file?.fileName ?? file?.FileName ?? ""),
        filePath: file?.filePath ?? file?.FilePath ?? null,
        fileType: file?.fileType ?? file?.FileType ?? null,
        folderName: file?.folderName ?? file?.FolderName ?? null,
        accessToken: file?.accessToken ?? file?.AccessToken ?? null,
      })),
      externalLinks: (Array.isArray(externalLinks) ? externalLinks : []).map(
        (link) => ({
          title: link?.title ?? link?.Title ?? "Link",
          url: link?.url ?? link?.Url ?? "",
        }),
      ),
    };
  };

  const updateFileFolder = (fileIndex: number, folderName: string | null) => {
    const nextFiles = normalizedFiles.map((file, idx) =>
      idx === fileIndex ? { ...file, folderName } : file,
    );
    const nextDevice = {
      ...(typeof device === "object" && device ? device : null),
      files: nextFiles,
    };

    setDevice(nextDevice);

    const payload = buildUpdatePayload(nextDevice);
    if (payload && isNativeHostAvailable()) {
      void sendBridgeCommand("update_device", payload);
    }
  };

  const getFileExtension = (name: string) => {
    const trimmed = name.trim();
    const dot = trimmed.lastIndexOf(".");
    if (dot === -1) return "";
    return trimmed.slice(dot).toLowerCase();
  };

  const matchesTypeFilter = (entry: any, filterKey: string) => {
    if (filterKey === "all") return true;
    const fileType = String(entry?.fileType ?? "").toLowerCase();
    const ext = getFileExtension(String(entry?.fileName ?? ""));
    const option = fileTypeOptions.find((opt) => opt.key === filterKey);
    if (!option) return true;
    if (option.key === "images" && fileType.startsWith("image/")) return true;
    if (option.key === "audio" && fileType.startsWith("audio/")) return true;
    if (option.key === "video" && fileType.startsWith("video/")) return true;
    if (option.key === "pdf" && fileType.includes("pdf")) return true;
    return option.extensions.includes(ext);
  };

  const filteredUnassignedEntries = useMemo(() => {
    const q = moveSearch.trim().toLowerCase();
    return unassignedEntries.filter((entry) => {
      if (!matchesTypeFilter(entry, moveTypeFilter)) return false;
      if (!q) return true;
      return String(entry.fileName ?? "")
        .toLowerCase()
        .includes(q);
    });
  }, [moveSearch, moveTypeFilter, unassignedEntries]);

  const toggleMoveSelection = (index: number) => {
    setMoveSelection((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const selectAllUnassigned = () => {
    setMoveSelection(
      new Set(filteredUnassignedEntries.map((entry) => entry.index)),
    );
  };

  const clearMoveSelection = () => {
    setMoveSelection(new Set());
  };

  const confirmMoveFiles = () => {
    const target = moveTargetFolder.trim();
    if (!target) {
      setPopup({
        title: "Choose a folder",
        message: "Select a target folder before moving files.",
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

    if (moveSelection.size === 0) {
      setPopup({
        title: "Nothing selected",
        message: "Select at least one file to move.",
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

    const nextFiles = normalizedFiles.map((file, idx) =>
      moveSelection.has(idx) ? { ...file, folderName: target } : file,
    );
    const nextDevice = {
      ...(typeof device === "object" && device ? device : null),
      files: nextFiles,
    };

    setDevice(nextDevice);
    setOpenFolders((prev) => new Set(prev).add(target));

    const payload = buildUpdatePayload(nextDevice);
    if (payload && isNativeHostAvailable()) {
      void sendBridgeCommand("update_device", payload);
    }

    setIsMoveFilesDialogOpen(false);
    setMoveTargetFolder("");
    setMoveSearch("");
    setMoveTypeFilter("all");
    setMoveSelection(new Set());
  };

  const applyRemoveFolder = (folderName: string) => {
    const trimmed = folderName.trim();
    if (!trimmed) return;

    const nextFiles = normalizedFiles.map((file) =>
      String(file.folderName ?? "").trim() === trimmed
        ? { ...file, folderName: null }
        : file,
    );
    const nextFolders = fileFolders.filter((f) => f !== trimmed);

    setFileFolders(nextFolders);
    setOpenFolders((prev) => {
      const next = new Set(prev);
      next.delete(trimmed);
      return next;
    });

    const nextDevice = {
      ...(typeof device === "object" && device ? device : null),
      files: nextFiles,
      folderNames: nextFolders,
    };

    setDevice(nextDevice);

    const payload = buildUpdatePayload(nextDevice);
    if (payload && isNativeHostAvailable()) {
      void sendBridgeCommand("update_device", payload);
    }
  };

  const removeFolder = (folderName: string) => {
    const trimmed = folderName.trim();
    if (!trimmed) return;
    setPopup({
      title: "Remove folder",
      message: `Remove folder "${trimmed}"? Files inside will be moved to Unassigned.`,
      actions: [
        {
          label: "Cancel",
          onClick: closePopup,
        },
        {
          label: "Remove",
          variant: "danger",
          onClick: () => {
            closePopup();
            applyRemoveFolder(trimmed);
          },
        },
      ],
    });
  };

  return (
    <>
      <PopupDialog
        isOpen={Boolean(popup)}
        title={popup?.title}
        message={popup?.message ?? ""}
        actions={popup?.actions ?? []}
        onClose={closePopup}
      />
      {isAddRelationshipOpen && (
        <div
          data-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => {
              setIsAddRelationshipOpen(false);
              setRelationshipSearch("");
              setSelectedRelatedDeviceId("");
            }}
          />

          <div className="relative w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                Add relationship
              </h2>
              <button
                type="button"
                onClick={() => {
                  setIsAddRelationshipOpen(false);
                  setRelationshipSearch("");
                  setSelectedRelatedDeviceId("");
                }}
                className="px-3 py-2 rounded-xl text-sm font-medium bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition"
              >
                Close
              </button>
            </div>

            <input
              value={relationshipSearch}
              onChange={(e) => setRelationshipSearch(e.target.value)}
              placeholder="Search devices…"
              className="w-full px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
            />

            <div className="mt-3 max-h-72 overflow-y-auto rounded-lg border border-neutral-200 dark:border-neutral-700">
              {filteredSelectableDevices.length === 0 ? (
                <div className="p-4 text-sm text-neutral-600 dark:text-neutral-400">
                  No devices found.
                </div>
              ) : (
                <div className="divide-y divide-neutral-200 dark:divide-neutral-700">
                  {filteredSelectableDevices.map((d: any) => {
                    const selected = selectedRelatedDeviceId === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setSelectedRelatedDeviceId(d.id)}
                        className={`w-full text-left p-3 transition ${
                          selected
                            ? "bg-neutral-100 dark:bg-neutral-800"
                            : "bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                              {d.name}
                            </p>
                            <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                              {[d.manufacturer, d.modelNumber]
                                .filter(Boolean)
                                .join(" • ")}
                            </p>
                          </div>
                          {selected && (
                            <span className="text-xs font-medium text-neutral-700 dark:text-neutral-200">
                              Selected
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!selectedRelatedDeviceId}
              onClick={handleAddRelationship}
              className="mt-4 w-full px-4 py-3 rounded-xl text-sm font-medium bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Create one-way relationship
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-6 pb-8">
        {/* Header with Back Button */}
        <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4">
          <button
            onClick={() => navigate(-1)}
            className="flex items-center gap-2 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 transition mb-4"
          >
            <ArrowLeft className="h-5 w-5" />
            <span className="text-sm font-medium">Back</span>
          </button>

          <div className="flex items-start justify-between">
            <div className="flex-1">
              <div className="flex items-center gap-3">
                <h1 className="text-3xl font-bold text-neutral-900 dark:text-neutral-100">
                  {device.name}
                </h1>
                <button
                  onClick={() => {
                    const next = !isFavorite;
                    setIsFavorite(next);

                    const id = (currentDeviceId ?? "").trim();
                    if (id && isNativeHostAvailable()) {
                      void sendBridgeCommand("set_favorite", {
                        id,
                        isFavorite: next,
                      });
                    }
                  }}
                  className="p-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                >
                  <Star
                    className={`h-6 w-6 transition-all ${
                      isFavorite
                        ? "fill-yellow-400 text-yellow-400"
                        : "text-neutral-400 dark:text-neutral-500"
                    }`}
                  />
                </button>
              </div>
              <p className="text-lg text-neutral-600 dark:text-neutral-400 mt-1">
                {device.manufacturer}
              </p>

              {/* TAGS */}
              {Array.isArray(device.tags) &&
                filterDisplayTags(device.tags).length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-3">
                    {filterDisplayTags(device.tags).map((tag: string) => {
                      const colors = getTagColor(tag);
                      return (
                        <span
                          key={tag}
                          className={`px-3 py-1 rounded-lg text-xs border-2 ${colors.lightBorder} ${colors.lightBg} ${colors.lightText} ${colors.darkBorder} ${colors.darkBg} ${colors.darkText}`}
                        >
                          {tag}
                        </span>
                      );
                    })}
                  </div>
                )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setIsEditOpen(true)}
                className="px-4 py-2 rounded-xl text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white transition flex items-center gap-2 shadow"
              >
                <Edit className="h-4 w-4" />
                Edit Device
              </button>

              <button
                type="button"
                onClick={() => setIsAddRelationshipOpen(true)}
                className="px-4 py-2 rounded-xl text-sm font-medium bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition flex items-center gap-2"
              >
                <Link className="h-4 w-4" />
                Add relationship
              </button>

              <button
                type="button"
                onClick={() => setIsEditNoteOpen(true)}
                className="px-4 py-2 rounded-xl text-sm font-medium bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition flex items-center gap-2"
              >
                <FileText className="h-4 w-4" />
                Edit note
              </button>

              <button
                onClick={handleDelete}
                className="px-4 py-2 rounded-xl text-sm font-medium bg-red-100 hover:bg-red-200 dark:bg-red-900/30 dark:hover:bg-red-900/50 text-red-700 dark:text-red-400 transition flex items-center gap-2"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
            </div>
          </div>
        </div>
        {/* Main Content */}
        <div className="grid grid-cols-1 gap-6">
          <div className="space-y-6">
            {/* Description */}
            {hasDescription && (
              <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-6 overflow-hidden">
                <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100 mb-4">
                  Description
                </h2>
                <p className="text-neutral-700 dark:text-neutral-300 leading-relaxed wrap-break-word overflow-wrap-anywhere">
                  {device.description}
                </p>
              </div>
            )}

            {/* Files */}
            <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-6">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                  Files
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMoveTargetFolder("");
                      setMoveSelection(new Set());
                      setMoveSearch("");
                      setMoveTypeFilter("all");
                      setIsMoveFilesDialogOpen(true);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-sm transition ${
                      unassignedEntries.length > 0
                        ? "bg-blue-600 text-white hover:bg-blue-700"
                        : "bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-500 cursor-not-allowed"
                    }`}
                    disabled={unassignedEntries.length === 0}
                  >
                    Move files
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsFolderDialogOpen(true)}
                    className="px-3 py-1.5 rounded-lg text-sm bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition"
                  >
                    New folder
                  </button>
                </div>
              </div>

              <div className="space-y-5">
                {folderOrder.every(
                  (folderName) =>
                    (folderBuckets.get(folderName) ?? []).length === 0,
                ) && (
                  <div className="rounded-lg border border-dashed border-neutral-200 dark:border-neutral-700 p-3 text-sm text-neutral-500 dark:text-neutral-400">
                    No files added yet.
                  </div>
                )}
                {folderOrder.map((folderName) => {
                  const entries = folderBuckets.get(folderName) ?? [];
                  const showEmpty =
                    folderName !== "" &&
                    fileFolders.includes(folderName) &&
                    entries.length === 0;

                  if (folderName === "" && entries.length === 0) {
                    return null;
                  }

                  const isOpen = openFolders.has(folderName);

                  return (
                    <div key={folderName || "unassigned"}>
                      <button
                        type="button"
                        onClick={() => toggleFolderOpen(folderName)}
                        onContextMenu={(e) => {
                          if (!folderName) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setFolderMenu({
                            x: e.clientX,
                            y: e.clientY,
                            folderName,
                          });
                        }}
                        onPointerDown={(e) => {
                          if (e.button !== 2 || !folderName) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setFolderMenu({
                            x: e.clientX,
                            y: e.clientY,
                            folderName,
                          });
                        }}
                        className="w-full flex items-center justify-between rounded-lg px-2 py-2 text-xs uppercase tracking-wide text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800/60 transition"
                      >
                        <span>{folderName ? folderName : "Unassigned"}</span>
                        <span className="flex items-center gap-2">
                          <span>{entries.length}</span>
                          <span aria-hidden="true">{isOpen ? "v" : ">"}</span>
                        </span>
                      </button>

                      {isOpen && (
                        <>
                          {entries.length === 0 && showEmpty ? (
                            <div className="mt-2 rounded-lg border border-dashed border-neutral-200 dark:border-neutral-700 p-3 text-sm text-neutral-500 dark:text-neutral-400">
                              No files in this folder.
                            </div>
                          ) : (
                            <div className="mt-2 space-y-2">
                              {entries.map((entry) => (
                                <button
                                  key={`${entry.fileName}-${entry.index}`}
                                  type="button"
                                  onClick={() => handleOpenFile(entry)}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setFileMenu({
                                      x: e.clientX,
                                      y: e.clientY,
                                      fileIndex: entry.index,
                                    });
                                  }}
                                  onPointerDown={(e) => {
                                    if (e.button !== 2) return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setFileMenu({
                                      x: e.clientX,
                                      y: e.clientY,
                                      fileIndex: entry.index,
                                    });
                                  }}
                                  className="w-full text-left p-3 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                                >
                                  <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                                    {entry.fileName}
                                  </p>
                                  {(entry.fileType ?? "") && (
                                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                                      {entry.fileType}
                                    </p>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Device Details */}
            {hasModelNumber && (
              <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-6">
                <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100 mb-4">
                  Device Details
                </h2>
                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <Package className="h-5 w-5 text-neutral-500 dark:text-neutral-400 mt-0.5 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide">
                        Model Number
                      </p>
                      <p className="text-sm text-neutral-900 dark:text-neutral-100 font-medium wrap-break-word">
                        {device.modelNumber}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Relationships */}
            {hasRelationships && (
              <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-6">
                <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100 mb-4 flex items-center gap-2">
                  <Link className="h-5 w-5" />
                  Relationships
                </h2>

                <div className="space-y-3">
                  {((device as any).relatedDevices as any[]).map(
                    (rel: any, index: number) => {
                      const relatedDeviceId = (rel?.relatedDeviceId ??
                        rel?.RelatedDeviceId) as string | undefined;
                      const relatedDeviceName = (rel?.relatedDeviceName ??
                        rel?.RelatedDeviceName) as string | undefined;
                      const relationship = (rel?.relationship ??
                        rel?.Relationship) as string | undefined;

                      const trimmedName =
                        typeof relatedDeviceName === "string"
                          ? relatedDeviceName.trim()
                          : "";

                      const canNavigate = Boolean(
                        relatedDeviceId && relatedDeviceId.trim().length > 0,
                      );

                      const matchedDevice = canNavigate
                        ? deviceOptions.find(
                            (d: any) => d?.id === relatedDeviceId,
                          )
                        : null;
                      const fallbackLabel = (matchedDevice?.name ?? "").trim();

                      const label =
                        trimmedName ||
                        (fallbackLabel.length > 0
                          ? fallbackLabel
                          : relatedDeviceId) ||
                        "(unknown device)";

                      return (
                        <button
                          key={
                            rel?.id ?? rel?.Id ?? `${relatedDeviceId}-${index}`
                          }
                          type="button"
                          disabled={!canNavigate}
                          onClick={() => {
                            if (!canNavigate) return;
                            navigate(`/devicedetails/${relatedDeviceId}`, {
                              state: {
                                device: matchedDevice ?? {
                                  id: relatedDeviceId,
                                },
                              },
                            });
                          }}
                          className={`w-full text-left flex items-center gap-2 p-3 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 transition ${
                            canNavigate
                              ? "hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                              : "opacity-60 cursor-not-allowed"
                          }`}
                        >
                          <Link className="h-4 w-4 text-neutral-500 dark:text-neutral-400 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                              {label}
                            </p>
                            {relationship && relationship.trim().length > 0 && (
                              <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                {relationship}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    },
                  )}
                </div>
              </div>
            )}

            {/* External Links */}
            {device.externalLinks && device.externalLinks.length > 0 && (
              <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-6">
                <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100 mb-4 flex items-center gap-2">
                  <Link className="h-5 w-5" />
                  External Links
                </h2>
                <div className="space-y-3">
                  {device.externalLinks.map((link: any, index: number) => {
                    const url = (link?.url ?? link?.Url) as string | undefined;
                    const title = (
                      (link?.title ?? link?.Title ?? url) as string | undefined
                    )?.trim();
                    const hasUrl = Boolean(
                      url && String(url).trim().length > 0,
                    );

                    return (
                      <a
                        key={index}
                        href={hasUrl ? url : "#"}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          if (!hasUrl) {
                            e.preventDefault();
                            return;
                          }

                          // In the WinUI host, force opening in the user's default browser
                          // (instead of inside WebView2/new WebView windows).
                          if (isNativeHostAvailable()) {
                            e.preventDefault();
                            void sendBridgeCommand("open_url", { url });
                          }
                        }}
                        className={`flex items-center gap-2 p-3 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 transition ${
                          hasUrl
                            ? "hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                            : "opacity-60 cursor-not-allowed"
                        }`}
                      >
                        <Link className="h-4 w-4 text-neutral-500 dark:text-neutral-400 shrink-0" />
                        <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                          {title && title.length > 0
                            ? title
                            : "(untitled link)"}
                        </span>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Markdown Notes */}
            {hasNotes && (
              <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-6 overflow-hidden">
                <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100 mb-4">
                  Quick Notes
                </h2>
                <MarkdownPreview
                  markdown={String(device.markdownNotes ?? "")}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {fileMenu ? (
        <div
          className="fixed z-[9999] min-w-[180px] rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl shadow-black/20 p-1 text-sm text-neutral-800 dark:text-neutral-100"
          style={{ top: fileMenu.y, left: fileMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              updateFileFolder(fileMenu.fileIndex, null);
              setFileMenu(null);
            }}
            className="w-full text-left px-3 py-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
          >
            Unassigned
          </button>
          {fileFolders.map((folder) => (
            <button
              key={folder}
              type="button"
              onClick={() => {
                updateFileFolder(fileMenu.fileIndex, folder);
                setFileMenu(null);
              }}
              className="w-full text-left px-3 py-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
            >
              {folder}
            </button>
          ))}
        </div>
      ) : null}

      {folderMenu ? (
        <div
          className="fixed z-[9999] min-w-[180px] rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl shadow-black/20 p-1 text-sm text-neutral-800 dark:text-neutral-100"
          style={{ top: folderMenu.y, left: folderMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              removeFolder(folderMenu.folderName);
              setFolderMenu(null);
            }}
            className="w-full text-left px-3 py-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition text-red-600 dark:text-red-400"
          >
            Remove folder
          </button>
        </div>
      ) : null}

      {isFolderDialogOpen ? (
        <div
          data-modal="true"
          className="fixed inset-0 z-[9998] flex items-end sm:items-center justify-center"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => {
              setIsFolderDialogOpen(false);
              setNewFolderName("");
            }}
          />
          <div className="relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xl shadow-black/20 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  New folder
                </h4>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                  Create a folder for this device’s files.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsFolderDialogOpen(false);
                  setNewFolderName("");
                }}
                className="h-9 w-9 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
                aria-label="Close"
              >
                X
              </button>
            </div>

            <div className="mt-4">
              <input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name"
                className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    createFolder();
                  }
                }}
              />
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsFolderDialogOpen(false);
                  setNewFolderName("");
                }}
                className="px-3 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={createFolder}
                className="px-3 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {isMoveFilesDialogOpen ? (
        <div
          data-modal="true"
          className="fixed inset-0 z-[9998] flex items-end sm:items-center justify-center"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => {
              setIsMoveFilesDialogOpen(false);
              setMoveTargetFolder("");
              setMoveSelection(new Set());
              setMoveSearch("");
              setMoveTypeFilter("all");
            }}
          />
          <div className="relative w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xl shadow-black/20 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  Move unassigned files
                </h4>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                  Select multiple files and move them into a folder.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsMoveFilesDialogOpen(false);
                  setMoveTargetFolder("");
                  setMoveSelection(new Set());
                  setMoveSearch("");
                  setMoveTypeFilter("all");
                }}
                className="h-9 w-9 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
                aria-label="Close"
              >
                X
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide">
                  Target folder
                </label>
                <select
                  value={moveTargetFolder}
                  onChange={(e) => setMoveTargetFolder(e.target.value)}
                  className="mt-2 w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100"
                >
                  <option value="">Select a folder</option>
                  {fileFolders.length === 0 ? (
                    <option value="" disabled>
                      Create a folder first
                    </option>
                  ) : (
                    fileFolders.map((folder) => (
                      <option key={folder} value={folder}>
                        {folder}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide">
                  Filters
                </label>
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={moveSearch}
                    onChange={(e) => setMoveSearch(e.target.value)}
                    placeholder="Search by filename..."
                    className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100"
                  />
                  <select
                    value={moveTypeFilter}
                    onChange={(e) => setMoveTypeFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100"
                  >
                    {fileTypeOptions.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-neutral-200 dark:border-neutral-800 max-h-60 overflow-auto">
              {filteredUnassignedEntries.length === 0 ? (
                <div className="p-4 text-sm text-neutral-500 dark:text-neutral-400">
                  No unassigned files match the filters.
                </div>
              ) : (
                <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {filteredUnassignedEntries.map((entry) => (
                    <label
                      key={`${entry.fileName}-${entry.index}`}
                      className="flex items-center gap-3 p-3 text-sm text-neutral-800 dark:text-neutral-200"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-blue-600"
                        checked={moveSelection.has(entry.index)}
                        onChange={() => toggleMoveSelection(entry.index)}
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                          {entry.fileName}
                        </div>
                        {entry.fileType ? (
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                            {entry.fileType}
                          </div>
                        ) : null}
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 text-sm text-neutral-600 dark:text-neutral-400">
              <span>
                Selected: {moveSelection.size} /{" "}
                {filteredUnassignedEntries.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={selectAllUnassigned}
                  className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={clearMoveSelection}
                  className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsMoveFilesDialogOpen(false);
                  setMoveTargetFolder("");
                  setMoveSelection(new Set());
                  setMoveSearch("");
                  setMoveTypeFilter("all");
                }}
                className="px-3 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmMoveFiles}
                className="px-3 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700"
              >
                Move files
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <EditDevice
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        device={device}
        onUpdate={(updatedDevice: any) => {
          setDevice(updatedDevice);
        }}
      />

      <HyperMdNoteDialog
        isOpen={isEditNoteOpen}
        title={`Notes: ${device.name}`}
        initialValue={String(device.markdownNotes ?? "")}
        onClose={() => setIsEditNoteOpen(false)}
        onSave={handleSaveNote}
      />
    </>
  );
};

export default DeviceDetailsPage;
