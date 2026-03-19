import { useEffect, useMemo, useState } from "react";
import { Plus, ArrowLeft, Settings2, Trash2 } from "lucide-react";
import Collections from "../../components/Collections/Collections";
import DeviceCard from "../../components/DeviceCard/DeviceCard";
import { motion } from "framer-motion";
import { getDeviceImage, filterDisplayTags } from "../../utils/deviceIcon";
import { useNavigate } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../../state/hooks";
import {
  collectionAdded,
  collectionRemoved,
  collectionsSelectors,
  createCollectionId,
  deviceAddedToCollection,
  deviceRemovedFromCollection,
  selectCollectionMemberships,
} from "../../state/collectionsSlice";
import {
  devicesSelectors,
  deviceUpserted,
  selectDevicesSource,
  testDevicesLoaded,
} from "../../state/devicesSlice";
import { testDevices } from "../../state/testDevices";
import { formatTimeAgo } from "../../utils/relativeTime";
import {
  isNativeHostAvailable,
  sendBridgeCommand,
} from "../../utils/nativeBridge";
import type { DeviceSummary } from "../../models/DeviceSummary";
import PopupDialog from "../../components/PopupDialog/PopupDialog";

// Create collection modal
const Modal = ({
  title,
  onClose,
  onAdd,
}: {
  title: string;
  onClose: () => void;
  onAdd: (name: string, description: string) => void;
}) => {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center"
    >
      {/* Full-screen semi-transparent overlay */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />
      {/* Modal content */}
      <div className="relative z-10 bg-white dark:bg-neutral-900 rounded-2xl p-6 w-96 shadow-2xl border border-neutral-200 dark:border-neutral-800">
        <h3 className="text-xl font-semibold mb-4 text-neutral-900 dark:text-neutral-100">
          {title}
        </h3>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Collection name"
          className="w-full p-3 mb-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 outline-none focus:ring-2 focus:ring-blue-500"
        />
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Description (optional)"
          rows={3}
          className="w-full p-3 mb-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 outline-none focus:ring-2 focus:ring-blue-500 resize-none"
        />
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              if (name.trim()) {
                onAdd(name.trim(), description.trim());
                setName("");
                setDescription("");
              }
            }}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 transition"
          >
            Add Collection
          </button>
        </div>
      </div>
    </div>
  );
};

const ManageDevicesModal = ({
  isOpen,
  title,
  devices,
  initialSelected,
  onClose,
  onSave,
}: {
  isOpen: boolean;
  title: string;
  devices: DeviceSummary[];
  initialSelected: string[];
  onClose: () => void;
  onSave: (selectedDeviceIds: string[]) => void;
}) => {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen) return;
    setSearch("");
    setSelected(new Set(initialSelected));
  }, [initialSelected, isOpen]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return devices;
    return devices.filter((d) => {
      const hay = [d.name, d.manufacturer, d.modelNumber]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [devices, search]);

  if (!isOpen) return null;

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center"
    >
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />

      <div className="relative z-10 bg-white dark:bg-neutral-900 rounded-2xl p-6 w-[520px] shadow-2xl border border-neutral-200 dark:border-neutral-800">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h3 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">
              {title}
            </h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
              Select devices to include in this collection.
            </p>
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition"
          >
            Close
          </button>
        </div>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search devices..."
          className="w-full p-3 mb-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 outline-none focus:ring-2 focus:ring-blue-500"
        />

        <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400 mb-2">
          <span>{filtered.length} devices</span>
          <div className="flex gap-2">
            <button
              onClick={() =>
                setSelected(
                  new Set(devices.map((d) => (d.id?.trim() || d.name).trim())),
                )
              }
              className="px-2 py-1 rounded-lg bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 transition"
              type="button"
            >
              Select all
            </button>
            <button
              onClick={() => setSelected(new Set())}
              className="px-2 py-1 rounded-lg bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 transition"
              type="button"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="max-h-72 overflow-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
          {filtered.map((d) => {
            const deviceKey = (d.id?.trim() || d.name).trim();
            const checked = selected.has(deviceKey);
            return (
              <label
                key={deviceKey}
                className="flex items-center gap-3 px-3 py-2 border-b border-neutral-200 dark:border-neutral-800 last:border-b-0 cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    setSelected((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(deviceKey);
                      else next.delete(deviceKey);
                      return next;
                    });
                  }}
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                    {d.name}
                  </div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-400 truncate">
                    {d.manufacturer}
                  </div>
                </div>
              </label>
            );
          })}
          {filtered.length === 0 && (
            <div className="px-4 py-10 text-center text-neutral-500 dark:text-neutral-400">
              No matching devices
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition"
          >
            Cancel
          </button>
          <button
            onClick={() => onSave(Array.from(selected))}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 transition"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};

const CollectionsPage = () => {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const activeSource = useAppSelector(selectDevicesSource);
  const deviceSummaries = useAppSelector(devicesSelectors.selectAll);
  const collections = useAppSelector(collectionsSelectors.selectAll);
  const memberships = useAppSelector(selectCollectionMemberships);
  const [showModal, setShowModal] = useState(false);
  const [selectedCollectionId, setSelectedCollectionId] = useState<
    string | null
  >(null);
  const [showManageDevices, setShowManageDevices] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  // Seed test data if this page is opened directly.
  useEffect(() => {
    if (activeSource === "test") {
      dispatch(testDevicesLoaded(testDevices));
    }
  }, [activeSource, dispatch]);

  const selectedCollection = useMemo(() => {
    if (!selectedCollectionId) return null;
    return collections.find((c) => c.id === selectedCollectionId) ?? null;
  }, [collections, selectedCollectionId]);

  const collectionCards = useMemo(() => {
    return collections.map((c) => {
      const count = memberships[c.id]?.length ?? c.deviceCount ?? 0;
      return {
        id: c.id,
        name: c.name,
        description: c.description ?? "",
        deviceCount: count,
        lastUpdated: formatTimeAgo(c.updatedAt),
      };
    });
  }, [collections, memberships]);

  const selectedDeviceIds = useMemo(() => {
    if (!selectedCollectionId) return [];
    return memberships[selectedCollectionId] ?? [];
  }, [memberships, selectedCollectionId]);

  const deviceByKey = useMemo(() => {
    const map = new Map<string, DeviceSummary>();
    for (const d of deviceSummaries) {
      const id = (d.id ?? "").trim();
      const name = (d.name ?? "").trim();
      if (id) map.set(id, d);
      if (name) map.set(name, d);
    }
    return map;
  }, [deviceSummaries]);

  const selectedDevices = useMemo(() => {
    return selectedDeviceIds
      .map((id) => deviceByKey.get(id))
      .filter(Boolean) as DeviceSummary[];
  }, [deviceByKey, selectedDeviceIds]);

  useEffect(() => {
    if (!isNativeHostAvailable()) return;
    if (!selectedCollectionId) return;

    // Member list is host-owned; request on-demand.
    void sendBridgeCommand("request_collection_members", {
      collectionId: selectedCollectionId,
    });
  }, [selectedCollectionId]);

  const handleAddCollection = (name: string, description: string) => {
    if (isNativeHostAvailable()) {
      void sendBridgeCommand("create_collection", {
        name,
        description,
      });
      setShowModal(false);
      return;
    }

    const collectionId = createCollectionId();
    dispatch(
      collectionAdded({
        id: collectionId,
        name,
        description,
      }),
    );
    setShowModal(false);
  };

  const handleDeleteCollection = (collectionId: string) => {
    const c = collections.find((x) => x.id === collectionId);
    if (!c) return;
    setDeleteTarget({ id: collectionId, name: c.name });
  };

  const confirmDeleteCollection = () => {
    if (!deleteTarget) return;

    // Optimistically update UI.
    dispatch(collectionRemoved(deleteTarget.id));
    if (isNativeHostAvailable()) {
      void sendBridgeCommand("delete_collection", { id: deleteTarget.id });
    }
    if (selectedCollectionId === deleteTarget.id) {
      setSelectedCollectionId(null);
    }
    setDeleteTarget(null);
  };

  const handleFavoriteToggle = (deviceKey: string, isFavorite: boolean) => {
    const key = (deviceKey ?? "").trim();
    if (!key) return;

    const existing = deviceSummaries.find(
      (d) => d.id === key || d.name === key,
    );
    if (!existing) return;

    // Persist to SQLite when running in the desktop app.
    if (isNativeHostAvailable() && activeSource === "real") {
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

  return (
    <div className="flex flex-col gap-6">
      <PopupDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete collection"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.name}"?`
            : ""
        }
        actions={[
          {
            label: "Cancel",
            onClick: () => setDeleteTarget(null),
          },
          {
            label: "Delete",
            variant: "danger",
            onClick: confirmDeleteCollection,
          },
        ]}
        onClose={() => setDeleteTarget(null)}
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
            {selectedCollection && (
              <button
                onClick={() => setSelectedCollectionId(null)}
                className="
                  p-2 rounded-xl
                  bg-neutral-300 dark:bg-neutral-800 
                  hover:bg-neutral-400 dark:hover:bg-neutral-700
                  text-neutral-900 dark:text-neutral-100
                  transition
                "
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <div>
              <h2 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
                {selectedCollection ? selectedCollection.name : "Collections"}
              </h2>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                {selectedCollection
                  ? `${selectedDevices.length} device${
                      selectedDevices.length !== 1 ? "s" : ""
                    } in this collection`
                  : "Organize your IoT devices into collections"}
              </p>
            </div>
          </div>
          {!selectedCollection ? (
            <button
              onClick={() => setShowModal(true)}
              className="
                flex items-center gap-2 px-4 py-2 rounded-xl
                bg-blue-600 hover:bg-blue-700 text-white
                text-sm font-medium
                transition shadow-md shadow-blue-900/20
              "
            >
              <Plus className="h-4 w-4" />
              New Collection
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowManageDevices(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-neutral-300 dark:bg-neutral-800 hover:bg-neutral-400 dark:hover:bg-neutral-700 text-neutral-900 dark:text-neutral-100 text-sm font-medium transition"
              >
                <Settings2 className="h-4 w-4" />
                Manage devices
              </button>
              <button
                onClick={() =>
                  selectedCollectionId &&
                  handleDeleteCollection(selectedCollectionId)
                }
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Conditional Rendering: Collections Grid or Devices Grid */}
      {!selectedCollection ? (
        <Collections
          collections={collectionCards}
          onCollectionClick={(collection) => {
            setSelectedCollectionId(collection.id);
          }}
          onDeleteCollection={handleDeleteCollection}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 items-start">
          {selectedDevices.length > 0 ? (
            selectedDevices.map((d, idx) => (
              <motion.div
                key={(d.id?.trim() || d.name).trim()}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: idx * 0.05 }}
              >
                <DeviceCard
                  id={d.id}
                  name={d.name}
                  manufacturer={d.manufacturer}
                  description={d.description ?? ""}
                  tags={filterDisplayTags(d.tags ?? [])}
                  dateAdded={d.createdAt}
                  hasDatasheet={false}
                  image={getDeviceImage(d.tags ?? [])}
                  isFavorite={Boolean(d.isFavorite)}
                  onFavoriteToggle={handleFavoriteToggle}
                  onClick={() => {
                    const target = ((d as any)?.id ??
                      (d as any)?.Id ??
                      d.name) as string;
                    navigate(`/devicedetails/${encodeURIComponent(target)}`, {
                      state: {
                        device: {
                          ...d,
                          relatedDevices: [],
                        },
                        isFavorite: Boolean(d.isFavorite),
                      },
                    });
                  }}
                />
              </motion.div>
            ))
          ) : (
            <div className="col-span-full flex flex-col items-center justify-center py-16">
              <p className="text-neutral-500 dark:text-neutral-400 text-lg">
                No devices in this collection
              </p>
            </div>
          )}
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <Modal
          title="Create New Collection"
          onClose={() => setShowModal(false)}
          onAdd={handleAddCollection}
        />
      )}

      {selectedCollection && (
        <ManageDevicesModal
          isOpen={showManageDevices}
          title={`Manage devices: ${selectedCollection.name}`}
          devices={deviceSummaries}
          initialSelected={selectedDeviceIds}
          onClose={() => setShowManageDevices(false)}
          onSave={(selectedIds) => {
            const existing = new Set(selectedDeviceIds);
            const next = new Set(selectedIds);

            for (const id of next) {
              if (!existing.has(id)) {
                dispatch(
                  deviceAddedToCollection({
                    collectionId: selectedCollection.id,
                    deviceId: id,
                  }),
                );

                if (isNativeHostAvailable()) {
                  void sendBridgeCommand("add_device_to_collection", {
                    collectionId: selectedCollection.id,
                    deviceId: id,
                  });
                }
              }
            }

            for (const id of existing) {
              if (!next.has(id)) {
                dispatch(
                  deviceRemovedFromCollection({
                    collectionId: selectedCollection.id,
                    deviceId: id,
                  }),
                );

                if (isNativeHostAvailable()) {
                  void sendBridgeCommand("remove_device_from_collection", {
                    collectionId: selectedCollection.id,
                    deviceId: id,
                  });
                }
              }
            }

            setShowManageDevices(false);
          }}
        />
      )}
    </div>
  );
};

export default CollectionsPage;
