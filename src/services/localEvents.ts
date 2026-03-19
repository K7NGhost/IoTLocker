type LocalHandler = (payload: any) => void;

const listeners = new Map<string, Set<LocalHandler>>();

export function onLocalEvent(type: string, handler: LocalHandler): () => void {
  if (!listeners.has(type)) {
    listeners.set(type, new Set());
  }
  listeners.get(type)!.add(handler);
  return () => offLocalEvent(type, handler);
}

export function offLocalEvent(type: string, handler: LocalHandler) {
  const set = listeners.get(type);
  if (!set) return;
  set.delete(handler);
  if (set.size === 0) listeners.delete(type);
}

export function emitLocalEvent(type: string, payload: any) {
  const set = listeners.get(type);
  if (!set || set.size === 0) return;
  set.forEach((handler) => {
    try {
      handler(payload);
    } catch (error) {
      console.error(`[localEvents] handler for ${type} failed`, error);
    }
  });
}
