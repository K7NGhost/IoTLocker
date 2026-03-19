import { useEffect, useMemo, useState } from "react";
import {
  isNativeHostAvailable,
  sendBridgeCommand,
  subscribeNativeEvent,
} from "../../utils/nativeBridge";

type SettingsPaths = {
  dataPath: string;
  attachmentsDir: string;
};

const SettingPage = () => {
  const hasHost = useMemo(() => isNativeHostAvailable(), []);
  const [paths, setPaths] = useState<SettingsPaths | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!hasHost) return;
    const off = subscribeNativeEvent("settings_paths", (payload: any) => {
      setPaths({
        dataPath: String(payload?.dataPath ?? payload?.DataPath ?? ""),
        attachmentsDir: String(
          payload?.attachmentsDir ?? payload?.AttachmentsDir ?? "",
        ),
      });
      setStatus("Paths loaded.");
    });
    return () => off();
  }, [hasHost]);

  return (
    <div className="p-4 space-y-4">
      <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4">
        <h2 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
          Settings
        </h2>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
          App configuration and diagnostics.
        </p>
      </div>

      {!hasHost ? (
        <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4">
          <p className="text-sm text-neutral-700 dark:text-neutral-300">
            Settings diagnostics are only available in the desktop app.
          </p>
        </div>
      ) : null}

      <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4">
        <h3 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          Debug
        </h3>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
          Show where the local database and attachments live on this machine.
        </p>

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            disabled={!hasHost}
            onClick={() => {
              setStatus("Loading paths...");
              void sendBridgeCommand("get_data_path");
            }}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Show DB Path
          </button>
        </div>

        {paths ? (
          <div className="mt-4 text-sm text-neutral-700 dark:text-neutral-300 space-y-2">
            <div>
              <div className="font-medium">Data file</div>
              <div className="break-all">{paths.dataPath}</div>
            </div>
            <div>
              <div className="font-medium">Attachments</div>
              <div className="break-all">{paths.attachmentsDir}</div>
            </div>
          </div>
        ) : null}

        {status ? (
          <div className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
            {status}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default SettingPage;
