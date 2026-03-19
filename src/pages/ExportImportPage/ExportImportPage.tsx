import { useEffect, useMemo, useState } from "react";
import {
  isNativeHostAvailable,
  sendBridgeCommand,
  subscribeNativeEvent,
} from "../../utils/nativeBridge";
import { useAppSelector } from "../../state/hooks";
import { devicesSelectors } from "../../state/devicesSlice";

type ExportOptions = {
  includeRelationships: boolean;
  includeNotes: boolean;
  includeFiles: boolean;
  bundleFiles: boolean;
  includeCollections: boolean;
  // When present and non-empty, only these device IDs are exported.
  deviceIds?: string[];
};

type ImportOptions = ExportOptions & {
  mergeCollectionsByName: boolean;
  includeCollections: boolean;
};

type ExportResult = {
  filePath: string;
  deviceCount: number;
  collectionCount: number;
  relationshipCount: number;
};

type ImportResult = {
  deviceCount: number;
  collectionCount: number;
  relationshipCount: number;
};

export default function ExportImportPage() {
  const hasHost = useMemo(() => isNativeHostAvailable(), []);

  const devices = useAppSelector(devicesSelectors.selectAll);

  const [exportOptions, setExportOptions] = useState<ExportOptions>({
    includeRelationships: true,
    includeNotes: true,
    includeFiles: true,
    bundleFiles: false,
    includeCollections: false,
  });

  const [importOptions, setImportOptions] = useState<ImportOptions>({
    includeRelationships: true,
    includeNotes: true,
    includeFiles: true,
    bundleFiles: false,
    mergeCollectionsByName: true,
    includeCollections: false,
  });

  const [isDevicePickerOpen, setIsDevicePickerOpen] = useState(false);
  const [deviceSearch, setDeviceSearch] = useState("");
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<Set<string>>(
    () => new Set(),
  );

  const [status, setStatus] = useState<string>("");
  const [lastExport, setLastExport] = useState<ExportResult | null>(null);
  const [lastImport, setLastImport] = useState<ImportResult | null>(null);

  const getPayloadNumber = (
    payload: any,
    camelKey: string,
    pascalKey: string,
  ) => {
    const raw = payload?.[camelKey] ?? payload?.[pascalKey];
    return Number(raw ?? 0);
  };

  const getPayloadString = (
    payload: any,
    camelKey: string,
    pascalKey: string,
  ) => {
    const raw = payload?.[camelKey] ?? payload?.[pascalKey];
    return String(raw ?? "");
  };

  useEffect(() => {
    const onExportComplete = (payload: any) => {
      setStatus("Export completed.");
      setLastExport({
        filePath: getPayloadString(payload, "filePath", "FilePath"),
        deviceCount: getPayloadNumber(payload, "deviceCount", "DeviceCount"),
        collectionCount: getPayloadNumber(
          payload,
          "collectionCount",
          "CollectionCount",
        ),
        relationshipCount: getPayloadNumber(
          payload,
          "relationshipCount",
          "RelationshipCount",
        ),
      });
    };

    const onExportFailed = (payload: any) => {
      setStatus(
        `Export failed: ${String(payload?.message ?? "Unknown error")}`,
      );
    };

    const onImportComplete = (payload: any) => {
      setStatus("Import completed.");
      setLastImport({
        deviceCount: getPayloadNumber(payload, "deviceCount", "DeviceCount"),
        collectionCount: getPayloadNumber(
          payload,
          "collectionCount",
          "CollectionCount",
        ),
        relationshipCount: getPayloadNumber(
          payload,
          "relationshipCount",
          "RelationshipCount",
        ),
      });
    };

    const onImportFailed = (payload: any) => {
      setStatus(
        `Import failed: ${String(payload?.message ?? "Unknown error")}`,
      );
    };

    const onInfo = (payload: any) => {
      const msg = String(payload?.message ?? "");
      if (msg) setStatus(msg);
    };

    if (!hasHost) return;

    const unsubscribes = [
      subscribeNativeEvent("export_complete", onExportComplete),
      subscribeNativeEvent("export_failed", onExportFailed),
      subscribeNativeEvent("import_complete", onImportComplete),
      subscribeNativeEvent("import_failed", onImportFailed),
      subscribeNativeEvent("transfer_info", onInfo),
    ];

    return () => {
      unsubscribes.forEach((off) => off());
    };
  }, [hasHost]);

  const checkboxClass = "h-4 w-4 accent-blue-600";

  const selectedCount = selectedDeviceIds.size;
  const hasSelection = selectedCount > 0;

  const devicesById = useMemo(() => {
    const map = new Map<string, (typeof devices)[number]>();
    devices.forEach((d) => map.set(d.id, d));
    return map;
  }, [devices]);

  const relatedDeviceIds = useMemo(() => {
    if (!exportOptions.includeRelationships) return new Set<string>();
    const ids = new Set<string>();
    selectedDeviceIds.forEach((id) => {
      const device = devicesById.get(id);
      if (!device?.relatedDevices) return;
      device.relatedDevices.forEach((rel) => {
        if (rel.relatedDeviceId && devicesById.has(rel.relatedDeviceId)) {
          ids.add(rel.relatedDeviceId);
        }
      });
    });
    return ids;
  }, [devicesById, exportOptions.includeRelationships, selectedDeviceIds]);

  const implicitRelatedIds = useMemo(() => {
    const ids = new Set<string>();
    relatedDeviceIds.forEach((id) => {
      if (!selectedDeviceIds.has(id)) ids.add(id);
    });
    return ids;
  }, [relatedDeviceIds, selectedDeviceIds]);

  const exportDeviceIds = useMemo(() => {
    if (!hasSelection) return undefined;
    const ids = new Set<string>(selectedDeviceIds);
    implicitRelatedIds.forEach((id) => ids.add(id));
    return ids;
  }, [hasSelection, implicitRelatedIds, selectedDeviceIds]);

  const filteredDevices = devices
    .filter((d) => {
      if (implicitRelatedIds.has(d.id)) return false;
      const q = deviceSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        (d.manufacturer ?? "").toLowerCase().includes(q) ||
        (d.modelNumber ?? "").toLowerCase().includes(q)
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const exportPayload: ExportOptions = {
    ...exportOptions,
    // Export page is device-focused; collections are not exported from UI.
    deviceIds: exportDeviceIds ? Array.from(exportDeviceIds) : undefined,
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl border bg-white/50 dark:bg-neutral-900/50 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4">
        <h2 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
          Export / Import
        </h2>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
          Move your device collection to another machine or user.
        </p>
      </div>

      {!hasHost ? (
        <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4">
          <p className="text-sm text-neutral-700 dark:text-neutral-300">
            Export/Import is only available in the WinUI desktop app (WebView2
            host), because it needs native file pickers and access to the local
            SQLite database.
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4">
          <h3 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            Export
          </h3>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
            Creates an IoTLocker export file (JSON or bundle).
          </p>

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="text-sm text-neutral-700 dark:text-neutral-300">
              Export scope:{" "}
              <span className="font-medium">
                {hasSelection
                  ? `Selected devices (${selectedCount})`
                  : "All devices"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!hasHost}
                onClick={() => setIsDevicePickerOpen(true)}
                className="px-3 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700 disabled:opacity-50"
              >
                Select devices
              </button>
              <button
                type="button"
                disabled={!hasHost || !hasSelection}
                onClick={() => setSelectedDeviceIds(new Set())}
                className="px-3 py-2 rounded-xl bg-neutral-200/60 dark:bg-neutral-800/60 text-neutral-900 dark:text-white hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60 disabled:opacity-50"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            <label className="flex items-center gap-3 text-sm text-neutral-800 dark:text-neutral-200">
              <input
                className={checkboxClass}
                type="checkbox"
                checked={exportOptions.includeNotes}
                onChange={(e) =>
                  setExportOptions((p) => ({
                    ...p,
                    includeNotes: e.target.checked,
                  }))
                }
              />
              Include Markdown notes (includes embedded screenshots)
            </label>

            <label className="flex items-center gap-3 text-sm text-neutral-800 dark:text-neutral-200">
              <input
                className={checkboxClass}
                type="checkbox"
                checked={exportOptions.includeFiles}
                onChange={(e) =>
                  setExportOptions((p) => ({
                    ...p,
                    includeFiles: e.target.checked,
                    bundleFiles: e.target.checked ? p.bundleFiles : false,
                  }))
                }
              />
              Include file metadata/paths
            </label>
            <label className="flex items-center gap-3 text-sm text-neutral-800 dark:text-neutral-200">
              <input
                className={checkboxClass}
                type="checkbox"
                checked={exportOptions.bundleFiles}
                onChange={(e) =>
                  setExportOptions((p) => ({
                    ...p,
                    bundleFiles: e.target.checked,
                    includeFiles: e.target.checked ? true : p.includeFiles,
                  }))
                }
              />
              Bundle attachments into export (zip)
            </label>

            <label className="flex items-center gap-3 text-sm text-neutral-800 dark:text-neutral-200">
              <input
                className={checkboxClass}
                type="checkbox"
                checked={exportOptions.includeRelationships}
                onChange={(e) =>
                  setExportOptions((p) => ({
                    ...p,
                    includeRelationships: e.target.checked,
                  }))
                }
              />
              Include relationships
            </label>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              disabled={!hasHost}
              onClick={() => {
                setStatus("Starting export...");
                void sendBridgeCommand("export_data", exportPayload);
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Export
            </button>
          </div>

          {lastExport ? (
            <div className="mt-4 text-sm text-neutral-700 dark:text-neutral-300">
              <div>Last export: {lastExport.filePath}</div>
              <div>
                Devices: {lastExport.deviceCount} • Relationships:{" "}
                {lastExport.relationshipCount}
              </div>
            </div>
          ) : null}
        </section>

        <section className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4">
          <h3 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            Import
          </h3>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
            Imports an IoTLocker export file into your local database.
          </p>

          <div className="mt-4 space-y-3">
            <label className="flex items-center gap-3 text-sm text-neutral-800 dark:text-neutral-200">
              <input
                className={checkboxClass}
                type="checkbox"
                checked={importOptions.includeNotes}
                onChange={(e) =>
                  setImportOptions((p) => ({
                    ...p,
                    includeNotes: e.target.checked,
                  }))
                }
              />
              Import Markdown notes
            </label>

            <label className="flex items-center gap-3 text-sm text-neutral-800 dark:text-neutral-200">
              <input
                className={checkboxClass}
                type="checkbox"
                checked={importOptions.includeFiles}
                onChange={(e) =>
                  setImportOptions((p) => ({
                    ...p,
                    includeFiles: e.target.checked,
                    bundleFiles: e.target.checked ? p.bundleFiles : false,
                  }))
                }
              />
              Import file metadata/paths
            </label>
            <label className="flex items-center gap-3 text-sm text-neutral-800 dark:text-neutral-200">
              <input
                className={checkboxClass}
                type="checkbox"
                checked={importOptions.bundleFiles}
                onChange={(e) =>
                  setImportOptions((p) => ({
                    ...p,
                    bundleFiles: e.target.checked,
                    includeFiles: e.target.checked ? true : p.includeFiles,
                  }))
                }
              />
              Import attachments from bundle (zip)
            </label>

            <label className="flex items-center gap-3 text-sm text-neutral-800 dark:text-neutral-200">
              <input
                className={checkboxClass}
                type="checkbox"
                checked={importOptions.includeRelationships}
                onChange={(e) =>
                  setImportOptions((p) => ({
                    ...p,
                    includeRelationships: e.target.checked,
                  }))
                }
              />
              Import relationships
            </label>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              disabled={!hasHost}
              onClick={() => {
                setStatus("Starting import...");
                void sendBridgeCommand("import_data", importOptions);
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Import
            </button>
          </div>

          {lastImport ? (
            <div className="mt-4 text-sm text-neutral-700 dark:text-neutral-300">
              <div>
                Imported: Devices {lastImport.deviceCount} • Relationships{" "}
                {lastImport.relationshipCount}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {status ? (
        <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4 text-sm text-neutral-700 dark:text-neutral-300">
          {status}
        </div>
      ) : null}

      {isDevicePickerOpen ? (
        <div
          data-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setIsDevicePickerOpen(false)}
          />
          <div className="relative w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xl shadow-black/20 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  Select devices to export
                </h4>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                  Selected devices will be exported. Leave empty to export all.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsDevicePickerOpen(false)}
                className="h-9 w-9 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
                aria-label="Close"
              >
                X
              </button>
            </div>

            <div className="mt-4 flex flex-col sm:flex-row gap-3 sm:items-center">
              <input
                value={deviceSearch}
                onChange={(e) => setDeviceSearch(e.target.value)}
                placeholder="Search by name, manufacturer, model..."
                className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedDeviceIds(
                      new Set(filteredDevices.map((d) => d.id)),
                    )
                  }
                  className="px-3 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDeviceIds(new Set())}
                  className="px-3 py-2 rounded-xl bg-neutral-200/60 dark:bg-neutral-800/60 text-neutral-900 dark:text-white hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60"
                >
                  None
                </button>
              </div>
            </div>

            <div className="mt-4 max-h-[55vh] overflow-auto rounded-2xl border border-neutral-200 dark:border-neutral-800">
              {filteredDevices.length === 0 ? (
                <div className="p-4 text-sm text-neutral-600 dark:text-neutral-400">
                  No devices match your search.
                </div>
              ) : (
                <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {filteredDevices.map((d) => {
                    const checked = selectedDeviceIds.has(d.id);
                    return (
                      <li key={d.id} className="p-3">
                        <label className="flex items-start gap-3 cursor-pointer">
                          <input
                            className={checkboxClass}
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = new Set(selectedDeviceIds);
                              if (e.target.checked) next.add(d.id);
                              else next.delete(d.id);
                              setSelectedDeviceIds(next);
                            }}
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                              {d.name}
                            </div>
                            <div className="text-xs text-neutral-600 dark:text-neutral-400 truncate">
                              {(d.manufacturer ?? "").trim() ||
                                "(no manufacturer)"}
                              {d.modelNumber ? ` -> ${d.modelNumber}` : ""}
                            </div>
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="text-sm text-neutral-700 dark:text-neutral-300">
                Selected:{" "}
                <span className="font-medium">{selectedDeviceIds.size}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsDevicePickerOpen(false)}
                  className="px-3 py-2 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white hover:bg-neutral-300 dark:hover:bg-neutral-700"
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
}
