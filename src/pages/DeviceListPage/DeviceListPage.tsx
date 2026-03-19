import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
} from "react";
import { createPortal } from "react-dom";
import {
  Plus,
  Search,
  Printer,
  FolderPlus,
  Link,
  Trash2,
  X,
  ChevronDown,
  LayoutGrid,
  List,
  Star,
  Calendar,
} from "lucide-react";
import DeviceCard from "../../components/DeviceCard/DeviceCard";
import AddDevice from "../../components/AddDevice/AddDevice";
import PopupDialog, {
  type PopupAction,
} from "../../components/PopupDialog/PopupDialog";
import { motion } from "framer-motion";
import DeviceSummary from "../../components/DeviceSummary/DeviceSummary";
import {
  filterDisplayTags,
  getDeviceImage,
  getIconKeyFromTags,
} from "../../utils/deviceIcon";
import { getTagColor } from "../../components/DeviceCard/TagColors";
import { useAppDispatch, useAppSelector } from "../../state/hooks";
import {
  devicesSelectors,
  devicesSourceChanged,
  deviceUpserted,
  deviceRemoved,
  selectDevicesSource,
  testDevicesLoaded,
} from "../../state/devicesSlice";
import {
  collectionAdded,
  collectionsSelectors,
  createCollectionId,
  deviceAddedToCollection,
} from "../../state/collectionsSlice";
import { testDevices } from "../../state/testDevices";
import {
  isNativeHostAvailable,
  sendBridgeCommand,
  subscribeNativeEvent,
} from "../../utils/nativeBridge";
// Using native selects here for simpler, reliable behavior

// Device type
type Device = {
  id: string;
  name: string;
  manufacturer: string;
  description: string;
  tags: string[];
  dateAdded: string;
  hasDatasheet: boolean;
  modelNumber?: string | null;
  isFavorite?: boolean;
  markdownNotes?: string | null;
};

const FILTERS_STORAGE_KEY = "iotlocker.deviceList.filters";

type StoredFilters = {
  search: string;
  scope: "all" | "favorites";
  tagFilter: string;
  sortBy: string;
};

type PopupState = {
  title?: string;
  message: string;
  actions: PopupAction[];
};

const DeviceListPage = () => {
  const dispatch = useAppDispatch();
  const activeSource = useAppSelector(selectDevicesSource);
  const deviceSummaries = useAppSelector(devicesSelectors.selectAll);
  const collections = useAppSelector(collectionsSelectors.selectAll);

  const [search, setSearch] = useState(() => {
    try {
      const raw = window.localStorage.getItem(FILTERS_STORAGE_KEY);
      if (!raw) return "";
      const parsed = JSON.parse(raw) as Partial<StoredFilters>;
      return typeof parsed.search === "string" ? parsed.search : "";
    } catch {
      return "";
    }
  });
  const [scope, setScope] = useState<"all" | "favorites">(() => {
    try {
      const raw = window.localStorage.getItem(FILTERS_STORAGE_KEY);
      if (!raw) return "all";
      const parsed = JSON.parse(raw) as Partial<StoredFilters>;
      return parsed.scope === "favorites" ? "favorites" : "all";
    } catch {
      return "all";
    }
  });
  const [tagFilter, setTagFilter] = useState<string>(() => {
    try {
      const raw = window.localStorage.getItem(FILTERS_STORAGE_KEY);
      if (!raw) return "";
      const parsed = JSON.parse(raw) as Partial<StoredFilters>;
      return typeof parsed.tagFilter === "string" ? parsed.tagFilter : "";
    } catch {
      return "";
    }
  });
  const [sortBy, setSortBy] = useState(() => {
    try {
      const raw = window.localStorage.getItem(FILTERS_STORAGE_KEY);
      if (!raw) return "recent";
      const parsed = JSON.parse(raw) as Partial<StoredFilters>;
      return typeof parsed.sortBy === "string" ? parsed.sortBy : "recent";
    } catch {
      return "recent";
    }
  });
  const [viewMode, setViewMode] = useState<"grid" | "list">(() => {
    try {
      const saved = window.localStorage.getItem(
        "iotlocker.deviceList.viewMode",
      );
      return saved === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });
  const [isAddDeviceOpen, setIsAddDeviceOpen] = useState(false);
  const [popup, setPopup] = useState<PopupState | null>(null);
  const [selectedDevice, setSelectedDevice] = useState<
    | (Device & {
        relatedDevices?: Array<{
          name: string;
          relationship: string;
          type: string;
        }>;
      })
    | null
  >(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    deviceId: string;
    deviceName: string;
  } | null>(null);
  const [isAddToCollectionOpen, setIsAddToCollectionOpen] = useState(false);
  const [addToCollectionTarget, setAddToCollectionTarget] = useState<{
    deviceId: string;
    deviceName: string;
  } | null>(null);
  const [pendingCreateAndAdd, setPendingCreateAndAdd] = useState<{
    collectionName: string;
    deviceId: string;
  } | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState("");
  const [newCollectionName, setNewCollectionName] = useState("");

  useEffect(() => {
    if (!isNativeHostAvailable()) return;
    if (!pendingCreateAndAdd) return;

    const handler = (payload: any) => {
      const name = String(payload?.name ?? payload?.Name ?? "").trim();
      const id = String(payload?.id ?? payload?.Id ?? "").trim();
      if (!name || !id) return;

      if (name !== pendingCreateAndAdd.collectionName) return;

      // Persist + update local UI membership
      dispatch(
        deviceAddedToCollection({
          collectionId: id,
          deviceId: pendingCreateAndAdd.deviceId,
        }),
      );
      void sendBridgeCommand("add_device_to_collection", {
        collectionId: id,
        deviceId: pendingCreateAndAdd.deviceId,
      });

      setPendingCreateAndAdd(null);
    };

    return subscribeNativeEvent("collection_updated", handler);
  }, [dispatch, pendingCreateAndAdd]);
  const [isRelationMode, setIsRelationMode] = useState(false);
  const [parentDevice, setParentDevice] = useState<string | null>(null);
  const [selectedRelations, setSelectedRelations] = useState<Set<string>>(
    new Set(),
  );
  const [deviceRelations, setDeviceRelations] = useState<
    Record<string, Array<{ name: string; relationship: string; type: string }>>
  >({});
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem("iotlocker.deviceList.viewMode", viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);

  useEffect(() => {
    try {
      const payload: StoredFilters = {
        search,
        scope,
        tagFilter,
        sortBy,
      };
      window.localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }, [search, scope, tagFilter, sortBy]);

  const formatShortDate = (value: string) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleDateString("en-US", {
      month: "2-digit",
      day: "2-digit",
      year: "2-digit",
    });
  };

  // Seed test data once (or whenever user switches back to test).
  useEffect(() => {
    if (activeSource === "test") {
      dispatch(testDevicesLoaded(testDevices));
    }
  }, [activeSource, dispatch]);

  const allDevices: Device[] = useMemo(() => {
    return deviceSummaries.map((d) => ({
      id: d.id,
      name: d.name || "(unnamed)",
      manufacturer: d.manufacturer || "",
      description: d.description ?? "",
      tags: filterDisplayTags(d.tags ?? []),
      dateAdded: d.createdAt || "",
      hasDatasheet: false,
      modelNumber: d.modelNumber,
      isFavorite: d.isFavorite,
      markdownNotes: d.markdownNotes,
    }));
  }, [deviceSummaries]);

  const tagOptions = useMemo(() => {
    const tags = Array.from(
      new Set(allDevices.flatMap((d) => (Array.isArray(d.tags) ? d.tags : []))),
    ).sort((a, b) => a.localeCompare(b));

    return [
      { label: "All tags", value: "" },
      ...tags.map((t) => ({ label: t, value: t })),
    ];
  }, [allDevices]);

  const handleFavoriteToggle = (deviceKey: string, isFavorite: boolean) => {
    const key = (deviceKey ?? "").trim();
    if (!key) return;

    const existing = deviceSummaries.find(
      (d) => d.id === key || d.name === key,
    );
    if (!existing) return;

    // Persist to SQLite when running in the desktop app.
    if (isNativeHostAvailable() && activeSource === "real") {
      // Only the real DB id is safe to persist against.
      const id = (existing.id ?? "").trim();
      if (id) {
        void sendBridgeCommand("set_favorite", { id, isFavorite });
      }
    }

    dispatch(
      deviceUpserted({
        ...existing,
        isFavorite,
        updatedAt: new Date().toISOString(),
      }),
    );
  };

  const handleContextMenu = (
    e: React.MouseEvent,
    deviceId: string,
    deviceName: string,
  ) => {
    setContextMenu({ x: e.clientX, y: e.clientY, deviceId, deviceName });
  };

  const closePopup = () => setPopup(null);

  const handlePrint = () => {
    if (contextMenu) {
      const target = contextMenu;
      setContextMenu(null);
      setPopup({
        title: "Print device",
        message: `Print ${target.deviceName}?`,
        actions: [
          {
            label: "Cancel",
            onClick: closePopup,
          },
          {
            label: "Print",
            variant: "primary",
            onClick: () => {
              closePopup();
              window.print();
            },
          },
        ],
      });
    }
  };

  const handleAddToCollection = () => {
    if (contextMenu) {
      setAddToCollectionTarget({
        deviceId: contextMenu.deviceId,
        deviceName: contextMenu.deviceName,
      });
      setContextMenu(null);
      if (collections.length > 0) {
        setSelectedCollectionId(collections[0].id);
      }
      setNewCollectionName("");
      setIsAddToCollectionOpen(true);
    }
  };

  const handleAddToRelation = () => {
    if (contextMenu) {
      setIsRelationMode(true);
      // Set the parent device (the one that was right-clicked)
      setParentDevice(contextMenu.deviceName);
      setSelectedRelations(new Set());
      setContextMenu(null);
    }
  };

  const handleRelationToggle = (deviceName: string, isSelected: boolean) => {
    setSelectedRelations((prev) => {
      const newSelected = new Set(prev);
      if (isSelected) {
        newSelected.add(deviceName);
      } else {
        newSelected.delete(deviceName);
      }
      return newSelected;
    });
  };

  const handleDelete = () => {
    if (contextMenu) {
      const target = contextMenu;
      setContextMenu(null);
      setPopup({
        title: "Delete device",
        message: `Are you sure you want to delete ${target.deviceName}?`,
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
              // Optimistically remove from the UI.
              dispatch(deviceRemoved(target.deviceId));

              // Ask the WinUI host to delete from persistence.
              if (isNativeHostAvailable()) {
                void sendBridgeCommand("delete_device", {
                  id: target.deviceId,
                });
              } else {
                console.warn(
                  "[DeviceListPage] delete_device called without WebView2 host; removed locally only",
                  { id: target.deviceId },
                );
              }
            },
          },
        ],
      });
    }
  };

  // Inline styled select to preserve previous CustomSelect look, but without portal
  const InlineSelect: React.FC<{
    value: string;
    onChange: (v: string) => void;
    options: { label: string; value: string }[];
    placeholder?: string;
  }> = ({ value, onChange, options, placeholder }) => {
    const [isOpenLocal, setIsOpenLocal] = useState(false);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const [pos, setPos] = useState<{
      top: number;
      left: number;
      width: number;
    } | null>(null);

    useEffect(() => {
      const onDocClick = (e: MouseEvent) => {
        const target = e.target as Node;
        // If click is inside the button/root, keep open
        if (rootRef.current && rootRef.current.contains(target)) return;
        // If click is inside the portal dropdown, keep open
        const portal = document.querySelector("[data-inline-select-portal]");
        if (portal && portal.contains(target)) return;
        setIsOpenLocal(false);
      };
      document.addEventListener("mousedown", onDocClick);
      return () => document.removeEventListener("mousedown", onDocClick);
    }, []);

    // measure position when opening (use viewport coords for fixed positioning)
    useLayoutEffect(() => {
      if (isOpenLocal && buttonRef.current) {
        const rect = buttonRef.current.getBoundingClientRect();
        setPos({
          top: rect.bottom + 6,
          left: rect.left,
          width: rect.width,
        });
      } else {
        setPos(null);
      }
    }, [isOpenLocal]);

    // close on page scroll, but allow scrolling inside the dropdown menu itself
    useEffect(() => {
      const onScroll = (e: Event) => {
        if (!isOpenLocal || !buttonRef.current) return;

        const target = e.target as Node | null;
        // If scroll originated inside the portal dropdown menu, just update position (don't close)
        const portal = document.querySelector("[data-inline-select-portal]");
        if (target && portal && portal.contains(target)) {
          return;
        }

        // Otherwise, close the dropdown
        setIsOpenLocal(false);
      };

      const onResize = () => setIsOpenLocal(false);

      window.addEventListener("scroll", onScroll, true);
      window.addEventListener("resize", onResize);
      return () => {
        window.removeEventListener("scroll", onScroll, true);
        window.removeEventListener("resize", onResize);
      };
    }, [isOpenLocal]);

    const selected = options.find((o) => o.value === value);

    return (
      <div ref={rootRef} className="relative">
        <button
          ref={buttonRef}
          onClick={() => setIsOpenLocal((s) => !s)}
          className="
            rounded-xl px-3 py-1.5 text-sm
            bg-neutral-100 dark:bg-neutral-800
            border border-neutral-200 dark:border-neutral-700
            text-neutral-700 dark:text-neutral-200
            flex items-center justify-between gap-2 w-[200px]
            cursor-pointer hover:bg-neutral-200 dark:hover:bg-neutral-700 transition
          "
        >
          <span className="truncate">{selected?.label || placeholder}</span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${
              isOpenLocal ? "rotate-180" : ""
            }`}
          />
        </button>

        {isOpenLocal &&
          pos &&
          createPortal(
            <div
              data-inline-select-portal
              style={{
                position: "fixed",
                top: pos.top,
                left: pos.left,
                minWidth: pos.width,
              }}
              className="z-99999"
            >
              <div className="rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 shadow-lg shadow-black/20 overflow-hidden">
                <div
                  className="p-2 space-y-1 max-h-60 overflow-y-auto"
                  onWheel={(e) => e.stopPropagation()}
                  onTouchMove={(e) => e.stopPropagation()}
                >
                  {options.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => {
                        onChange(opt.value);
                        setIsOpenLocal(false);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-lg text-sm whitespace-nowrap ${
                        value === opt.value
                          ? "bg-blue-600 text-white"
                          : "text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>,
            document.body,
          )}
      </div>
    );
  };

  // Close context menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };

    if (contextMenu) {
      document.addEventListener("click", handleClickOutside);
      return () => document.removeEventListener("click", handleClickOutside);
    }
  }, [contextMenu]);

  // Filter & sort devices (memoized)
  const filteredDevices = useMemo(() => {
    const list = allDevices
      .filter((d) => (scope === "favorites" ? Boolean(d.isFavorite) : true))
      .filter((d) => (tagFilter ? (d.tags ?? []).includes(tagFilter) : true))
      .filter(
        (d) =>
          (d.name ?? "").toLowerCase().includes(search.toLowerCase()) ||
          (d.manufacturer ?? "").toLowerCase().includes(search.toLowerCase()),
      );

    return list.sort((a, b) => {
      if (sortBy === "recent") {
        return (
          new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime()
        );
      } else if (sortBy === "name") {
        return a.name.localeCompare(b.name);
      } else if (sortBy === "manufacturer") {
        return a.manufacturer.localeCompare(b.manufacturer);
      }
      return 0;
    });
  }, [allDevices, scope, tagFilter, search, sortBy]);

  return (
    <div className="flex flex-col gap-6">
      <PopupDialog
        isOpen={Boolean(popup)}
        title={popup?.title}
        message={popup?.message ?? ""}
        actions={popup?.actions ?? []}
        onClose={closePopup}
      />
      {/* Page Header */}
      <div
        className="
    rounded-2xl border
    bg-white/50 dark:bg-neutral-900/50
    border-neutral-200 dark:border-neutral-800
    backdrop-blur-xl shadow-md shadow-black/5
    p-4
  "
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsAddDeviceOpen(true)}
              className="
        flex items-center gap-2 px-3 py-1.5 rounded-xl
        bg-blue-600 hover:bg-blue-700 text-white
        text-sm
        transition shadow-md shadow-blue-900/20
      "
            >
              <Plus className="h-4 w-4" />
              Add Device
            </button>

            <button
              onClick={() => {
                if (activeSource === "test") {
                  dispatch(devicesSourceChanged("real"));
                } else {
                  dispatch(testDevicesLoaded(testDevices));
                  dispatch(devicesSourceChanged("test"));
                }
              }}
              className="
                px-3 py-1.5 rounded-xl
                bg-neutral-100 dark:bg-neutral-800
                border border-neutral-200 dark:border-neutral-700
                text-neutral-700 dark:text-neutral-200
                text-sm
                hover:bg-neutral-200 dark:hover:bg-neutral-700
                transition
              "
            >
              {activeSource === "test" ? "Use real data" : "Use test data"}
            </button>
          </div>

          {isRelationMode && (
            <div className="flex items-center gap-3">
              <span className="text-sm text-neutral-700 dark:text-neutral-300">
                Parent: <span className="font-semibold">{parentDevice}</span> |
                Selected: {selectedRelations.size}
              </span>
              <button
                onClick={() => {
                  if (selectedRelations.size > 0 && parentDevice) {
                    // Create relations
                    const newRelations = { ...deviceRelations };

                    // Add relations to parent device
                    if (!newRelations[parentDevice]) {
                      newRelations[parentDevice] = [];
                    }
                    selectedRelations.forEach((childName) => {
                      const childDevice = allDevices.find(
                        (d) => d.name === childName,
                      );
                      if (childDevice) {
                        newRelations[parentDevice].push({
                          name: childName,
                          relationship: "Related Device",
                          type: getIconKeyFromTags(childDevice.tags) ?? "",
                        });
                      }
                    });

                    // Add reverse relations to child devices
                    selectedRelations.forEach((childName) => {
                      if (!newRelations[childName]) {
                        newRelations[childName] = [];
                      }
                      const parentDeviceData = allDevices.find(
                        (d) => d.name === parentDevice,
                      );
                      if (parentDeviceData) {
                        newRelations[childName].push({
                          name: parentDevice,
                          relationship: "Parent Device",
                          type: getIconKeyFromTags(parentDeviceData.tags) ?? "",
                        });
                      }
                    });

                    setDeviceRelations(newRelations);
                    setPopup({
                      title: "Relations created",
                      message: `Created ${selectedRelations.size} relation(s) for ${parentDevice}`,
                      actions: [
                        {
                          label: "OK",
                          variant: "primary",
                          onClick: closePopup,
                        },
                      ],
                    });
                  }

                  setIsRelationMode(false);
                  setParentDevice(null);
                  setSelectedRelations(new Set());
                }}
                className="
                  flex items-center gap-2 px-3 py-1.5 rounded-xl
                  bg-green-600 hover:bg-green-700 text-white
                  text-sm font-medium
                  transition shadow-md shadow-green-900/20
                "
              >
                Confirm Relations
              </button>
              <button
                onClick={() => {
                  setIsRelationMode(false);
                  setParentDevice(null);
                  setSelectedRelations(new Set());
                }}
                className="
                  flex items-center gap-2 px-3 py-1.5 rounded-xl
                  bg-red-600 hover:bg-red-700 text-white
                  text-sm
                  transition shadow-md shadow-red-900/20
                "
              >
                <X className="h-4 w-4" />
                Cancel
              </button>
            </div>
          )}
        </div>

        {/* Search + Filters Row */}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {/* Search Bar */}
          <div
            className="
        flex items-center gap-2
        px-3 py-1.5 rounded-xl
        bg-neutral-100 dark:bg-neutral-800
        border border-neutral-200 dark:border-neutral-700
        shadow-inner flex-1 min-w-[200px]
      "
          >
            <Search className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            <input
              type="text"
              placeholder="Search devices..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-transparent outline-none text-sm text-neutral-700 dark:text-neutral-200"
            />
          </div>

          {/* Scope (styled inline dropdown) */}
          <div>
            <InlineSelect
              value={scope}
              onChange={(v) =>
                setScope(v === "favorites" ? "favorites" : "all")
              }
              options={[
                { label: "All devices", value: "all" },
                { label: "Favorites", value: "favorites" },
              ]}
              placeholder="All devices"
            />
          </div>

          {/* Tag (styled inline dropdown) */}
          <div>
            <InlineSelect
              value={tagFilter}
              onChange={setTagFilter}
              options={tagOptions}
              placeholder="Tag"
            />
          </div>

          {/* Sort (styled inline dropdown) */}
          <div>
            <InlineSelect
              value={sortBy}
              onChange={setSortBy}
              options={[
                { label: "Most Recent", value: "recent" },
                { label: "Name (A → Z)", value: "name" },
                { label: "Manufacturer", value: "manufacturer" },
              ]}
              placeholder="Sort"
            />
          </div>

          {/* View Mode Toggle */}
          <div className="flex items-center rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-pressed={viewMode === "grid"}
              className={`px-3 py-2 text-sm flex items-center gap-2 transition ${
                viewMode === "grid"
                  ? "bg-blue-600 text-white"
                  : "text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700"
              }`}
              title="Grid view"
            >
              <LayoutGrid className="h-4 w-4" />
              Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-pressed={viewMode === "list"}
              className={`px-3 py-2 text-sm flex items-center gap-2 transition ${
                viewMode === "list"
                  ? "bg-blue-600 text-white"
                  : "text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700"
              }`}
              title="List view"
            >
              <List className="h-4 w-4" />
              List
            </button>
          </div>
        </div>
      </div>

      {/* Devices (Grid/List) */}
      {viewMode === "grid" ? (
        <div className="flex flex-wrap gap-4">
          {filteredDevices.length > 0 ? (
            filteredDevices.map((d) => (
              <motion.div
                key={d.id}
                className="rounded-2xl overflow-hidden hover:shadow-lg hover:shadow-black/10"
                whileHover={{
                  y: -4,
                }}
                transition={{
                  type: "spring",
                  stiffness: 260,
                  damping: 20,
                }}
              >
                <DeviceCard
                  id={d.id}
                  name={d.name}
                  manufacturer={d.manufacturer}
                  description={d.description}
                  tags={d.tags}
                  dateAdded={d.dateAdded}
                  hasDatasheet={d.hasDatasheet}
                  image={getDeviceImage(
                    deviceSummaries.find(
                      (x) => x.id === d.id || x.name === d.name,
                    )?.tags ?? [],
                  )}
                  isFavorite={Boolean(d.isFavorite)}
                  onFavoriteToggle={handleFavoriteToggle}
                  onClick={() => {
                    console.log("DEVICE LIST - CLICKED DEVICE:", d);
                    console.log(
                      "DEVICE LIST - markdownNotes:",
                      d.markdownNotes,
                    );
                    setSelectedDevice({
                      ...d,
                      relatedDevices: deviceRelations[d.name] || [],
                    });
                  }}
                  onContextMenu={handleContextMenu}
                  showRelationCheckbox={
                    isRelationMode && d.name !== parentDevice
                  }
                  isSelectedForRelation={selectedRelations.has(d.name)}
                  onRelationToggle={handleRelationToggle}
                />
              </motion.div>
            ))
          ) : (
            <div className="w-full text-center py-12">
              <p className="text-neutral-500 dark:text-neutral-400">
                {scope === "favorites"
                  ? "No favorites yet. Click the star on a device card to add it to favorites!"
                  : "No devices found."}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filteredDevices.length > 0 ? (
            filteredDevices.map((d) => {
              const tags = d.tags ?? [];
              const previewTags = tags.slice(0, 6);
              return (
                <div
                  key={d.id}
                  onClick={() => {
                    setSelectedDevice({
                      ...d,
                      relatedDevices: deviceRelations[d.name] || [],
                    });
                  }}
                  onContextMenu={(e) => handleContextMenu(e, d.id, d.name)}
                  className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-sm shadow-black/5 hover:shadow-md hover:shadow-black/10 transition p-3 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleFavoriteToggle(d.id, !Boolean(d.isFavorite));
                          }}
                          className="p-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition"
                          aria-label={
                            d.isFavorite
                              ? "Remove from favorites"
                              : "Add to favorites"
                          }
                        >
                          <Star
                            className={`h-4 w-4 transition-all ${
                              d.isFavorite
                                ? "fill-yellow-400 text-yellow-400"
                                : "text-neutral-400 dark:text-neutral-500"
                            }`}
                          />
                        </button>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 className="font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                              {d.name}
                            </h3>
                          </div>
                          <p className="text-sm text-neutral-600 dark:text-neutral-400 truncate">
                            {d.manufacturer}
                          </p>
                        </div>
                      </div>

                      {d.description && (
                        <p className="mt-2 text-sm text-neutral-700 dark:text-neutral-300 line-clamp-1">
                          {d.description}
                        </p>
                      )}

                      {previewTags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {previewTags.map((tag) => {
                            const colors = getTagColor(tag);
                            return (
                              <span
                                key={tag}
                                className={`px-2.5 py-0.5 rounded-lg text-xs border-2 ${colors.lightBorder} ${colors.darkBorder} ${colors.lightBg} ${colors.lightText} ${colors.darkBg} ${colors.darkText}`}
                              >
                                {tag}
                              </span>
                            );
                          })}
                          {tags.length > previewTags.length && (
                            <span className="px-2.5 py-0.5 rounded-lg text-xs border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300">
                              +{tags.length - previewTags.length}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="shrink-0 flex flex-col items-end gap-2">
                      <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
                        <Calendar className="h-3.5 w-3.5" />
                        <span>{formatShortDate(d.dateAdded)}</span>
                      </div>

                      {isRelationMode && d.name !== parentDevice && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRelationToggle(
                              d.name,
                              !selectedRelations.has(d.name),
                            );
                          }}
                          className="px-3 py-1 rounded-xl text-xs border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition"
                        >
                          {selectedRelations.has(d.name)
                            ? "Selected"
                            : "Select"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="w-full text-center py-12">
              <p className="text-neutral-500 dark:text-neutral-400">
                {scope === "favorites"
                  ? "No favorites yet. Click the star on a device to add it to favorites!"
                  : "No devices found."}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Add Device Modal */}
      <AddDevice
        isOpen={isAddDeviceOpen}
        onClose={() => setIsAddDeviceOpen(false)}
      />

      {/* Add To Collection Modal */}
      {isAddToCollectionOpen && addToCollectionTarget && (
        <div
          data-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center"
        >
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => {
              setIsAddToCollectionOpen(false);
              setAddToCollectionTarget(null);
            }}
          />

          <div className="relative z-10 bg-white dark:bg-neutral-900 rounded-2xl p-6 w-[420px] shadow-2xl border border-neutral-200 dark:border-neutral-800">
            <h3 className="text-xl font-semibold mb-1 text-neutral-900 dark:text-neutral-100">
              Add to collection
            </h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 mb-4">
              {addToCollectionTarget.deviceName}
            </p>

            <div className="mb-4">
              <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                Existing collection
              </label>
              <select
                value={selectedCollectionId}
                onChange={(e) => setSelectedCollectionId(e.target.value)}
                className="w-full p-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Select a collection</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() => {
                  const cid = selectedCollectionId.trim();
                  if (!cid) return;
                  dispatch(
                    deviceAddedToCollection({
                      collectionId: cid,
                      deviceId: addToCollectionTarget.deviceId,
                    }),
                  );

                  if (isNativeHostAvailable()) {
                    void sendBridgeCommand("add_device_to_collection", {
                      collectionId: cid,
                      deviceId: addToCollectionTarget.deviceId,
                    });
                  }

                  setIsAddToCollectionOpen(false);
                  setAddToCollectionTarget(null);
                }}
                disabled={!selectedCollectionId}
                className="mt-3 w-full px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 transition disabled:opacity-60 disabled:hover:bg-blue-600"
              >
                Add
              </button>
            </div>

            <div className="h-px bg-neutral-200 dark:bg-neutral-800 my-4" />

            <div>
              <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                Or create a new collection
              </label>
              <input
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                placeholder="New collection name"
                className="w-full p-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                onClick={() => {
                  const name = newCollectionName.trim();
                  if (!name) return;
                  if (isNativeHostAvailable()) {
                    // Let the host create the collection (it owns persistence and the id).
                    setPendingCreateAndAdd({
                      collectionName: name,
                      deviceId: addToCollectionTarget.deviceId,
                    });
                    void sendBridgeCommand("create_collection", { name });
                  } else {
                    const id = createCollectionId();
                    dispatch(collectionAdded({ id, name }));
                    dispatch(
                      deviceAddedToCollection({
                        collectionId: id,
                        deviceId: addToCollectionTarget.deviceId,
                      }),
                    );
                  }
                  setIsAddToCollectionOpen(false);
                  setAddToCollectionTarget(null);
                }}
                disabled={!newCollectionName.trim()}
                className="mt-3 w-full px-4 py-2 rounded-xl bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 hover:opacity-90 transition disabled:opacity-60"
              >
                Create + add
              </button>
            </div>

            <div className="flex justify-end mt-4">
              <button
                onClick={() => {
                  setIsAddToCollectionOpen(false);
                  setAddToCollectionTarget(null);
                }}
                className="px-4 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Device Summary Modal */}
      {selectedDevice && (
        <DeviceSummary
          isOpen={!!selectedDevice}
          onClose={() => setSelectedDevice(null)}
          device={{
            ...selectedDevice,
            relatedDevices: deviceRelations[selectedDevice.name] || [],
          }}
          isFavorite={Boolean(selectedDevice.isFavorite)}
          onFavoriteToggle={handleFavoriteToggle}
        />
      )}

      {/* Context Menu */}
      {contextMenu && (
        <div
          ref={menuRef}
          className="fixed z-9999 rounded-xl border bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 shadow-xl shadow-black/20 py-2 min-w-[200px]"
          style={{
            top: `${contextMenu.y}px`,
            left: `${contextMenu.x}px`,
          }}
        >
          <button
            onClick={handlePrint}
            className="w-full px-4 py-2.5 text-left text-sm text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition flex items-center gap-3"
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
          <button
            onClick={handleAddToCollection}
            className="w-full px-4 py-2.5 text-left text-sm text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition flex items-center gap-3"
          >
            <FolderPlus className="h-4 w-4" />
            Add to Collection
          </button>
          <button
            onClick={handleAddToRelation}
            className="w-full px-4 py-2.5 text-left text-sm text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition flex items-center gap-3"
          >
            <Link className="h-4 w-4" />
            Add to Relation
          </button>
          <div className="h-px bg-neutral-200 dark:bg-neutral-700 my-1" />
          <button
            onClick={handleDelete}
            className="w-full px-4 py-2.5 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition flex items-center gap-3"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </button>
        </div>
      )}
    </div>
  );
};

export default DeviceListPage;
