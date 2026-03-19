import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { onLocalEvent } from "../services/localEvents";
import { handleCommand, isLocalCommand } from "../services/sqliteBridge";

function computeHostAvailability(): boolean {
  if (typeof window === "undefined") return false;
  const anyWindow = window as unknown as Record<string, unknown>;
  const tauriGlobals = [
    "__TAURI_IPC__",
    "__TAURI__",
    "__TAURI_POST_MESSAGE__",
    "__TAURI_INTERNALS__",
  ];
  if (tauriGlobals.some((key) => Boolean(anyWindow[key]))) {
    return true;
  }
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.userAgent === "string" &&
    navigator.userAgent.includes("Tauri")
  ) {
    return true;
  }
  return false;
}

export function isNativeHostAvailable(): boolean {
  return computeHostAvailability();
}

export async function sendBridgeCommand(
  kind: string,
  payload?: unknown,
): Promise<void> {
  if (isLocalCommand(kind)) {
    try {
      await handleCommand(kind, payload as any);
    } catch (error) {
      console.error(`[nativeBridge] local(${kind}) failed`, error);
    }
    return;
  }
  if (!isNativeHostAvailable()) return;
  try {
    await invoke("bridge_send", { kind, payload });
  } catch (error) {
    console.error(`[nativeBridge] send(${kind}) failed`, error);
  }
}

export function subscribeNativeEvent<T>(
  event: string,
  handler: (payload: T) => void,
): () => void {
  const offLocal = onLocalEvent(event, handler as any);
  if (!isNativeHostAvailable()) {
    return () => offLocal();
  }

  let disposed = false;
  let unlisten: UnlistenFn | null = null;

  listen<T>(event, (evt) => handler(evt.payload))
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch((error) => {
      console.error(`[nativeBridge] listen(${event}) failed`, error);
    });

  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
    offLocal();
  };
}
