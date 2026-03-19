import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { UnlistenFn } from "@tauri-apps/api/event";

type BridgeHandler = (payload: any) => void;

const listeners: Record<string, Set<BridgeHandler>> = {};
const tauriListeners: Record<string, Promise<UnlistenFn> | null> = {};
let hostDetected = false;
let hostPollTimer: ReturnType<typeof setInterval> | null = null;

function isBridgeDebugEnabled() {
  return Boolean(import.meta.env?.DEV);
}

function computeNativeHostAvailability() {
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

function attachAllRegisteredListeners() {
  Object.keys(listeners).forEach((type) => {
    if (listeners[type]?.size) {
      ensureTauriListener(type);
    }
  });
}

function markHostAvailable() {
  if (hostDetected) return;
  hostDetected = true;
  if (hostPollTimer !== null) {
    clearInterval(hostPollTimer);
    hostPollTimer = null;
  }
  attachAllRegisteredListeners();
}

function scheduleHostPolling() {
  if (hostPollTimer !== null) return;
  if (typeof window === "undefined") return;
  hostPollTimer = window.setInterval(() => {
    if (computeNativeHostAvailability()) {
      markHostAvailable();
    }
  }, 1000);
}

function isNativeHostAvailable() {
  if (hostDetected) return true;
  if (computeNativeHostAvailability()) {
    markHostAvailable();
    return true;
  }
  scheduleHostPolling();
  return false;
}

function ensureTauriListener(type: string) {
  if (!isNativeHostAvailable()) return;
  if (tauriListeners[type]) return;

  const listenerPromise = listen(type, (event) => {
    const handlers = listeners[type];
    if (!handlers || handlers.size === 0) return;

    if (isBridgeDebugEnabled()) {
      const payload = event.payload;
      console.log("[HostBridge] event", {
        type,
        handlers: handlers.size,
        payloadIsArray: Array.isArray(payload),
      });
    }

    handlers.forEach((handler) => {
      try {
        handler(event.payload);
      } catch (error) {
        console.error(`[HostBridge] handler for ${type} failed`, error);
      }
    });
  });

  tauriListeners[type] = listenerPromise;

  listenerPromise.catch((error) => {
    console.error(`[HostBridge] failed to attach listener ${type}`, error);
    tauriListeners[type] = null;
  });
}

function detachIfIdle(type: string) {
  const hasHandlers = listeners[type] && listeners[type]!.size > 0;
  if (hasHandlers) return;

  const pending = tauriListeners[type];
  if (!pending) return;

  pending
    .then((unlisten) => {
      unlisten();
    })
    .catch(() => {
      /* ignore */
    })
    .finally(() => {
      tauriListeners[type] = null;
    });
}

const bridge = {
  isHostAvailable(): boolean {
    return isNativeHostAvailable();
  },

  send(type: string, payload?: any) {
    if (!isNativeHostAvailable()) {
      if (isBridgeDebugEnabled()) {
        console.warn(`[HostBridge] send(${type}) skipped; no native host`);
      }
      return;
    }

    invoke("bridge_send", { kind: type, payload }).catch((error) => {
      console.error(`[HostBridge] send(${type}) failed`, error);
    });
  },

  on(type: string, handler: BridgeHandler) {
    if (!listeners[type]) listeners[type] = new Set();
    listeners[type]!.add(handler);
    ensureTauriListener(type);
  },

  off(type: string, handler: BridgeHandler) {
    listeners[type]?.delete(handler);
    detachIfIdle(type);
  },
};

export default bridge;
