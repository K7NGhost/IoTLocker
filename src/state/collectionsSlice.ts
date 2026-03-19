import {
  createEntityAdapter,
  createSelector,
  createSlice,
} from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import type { RootState } from "./store";

export type Collection = {
  id: string;
  name: string;
  description?: string | null;
  deviceCount?: number | null;
  createdAt: string;
  updatedAt: string;
};

const collectionsAdapter = createEntityAdapter<Collection, string>({
  selectId: (c) => c.id,
  sortComparer: (a, b) => a.name.localeCompare(b.name),
});

export type CollectionsState = ReturnType<
  typeof collectionsAdapter.getInitialState
> & {
  memberships: Record<string, string[]>;
};

export function createCollectionId() {
  const anyCrypto = (globalThis as any)?.crypto as
    | { randomUUID?: () => string }
    | undefined;
  if (anyCrypto?.randomUUID) return anyCrypto.randomUUID();
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

const initialState: CollectionsState = {
  ...collectionsAdapter.getInitialState(),
  memberships: {},
};

export const collectionsSlice = createSlice({
  name: "collections",
  initialState,
  reducers: {
    collectionsHydrated(_state, action: PayloadAction<CollectionsState>) {
      return action.payload;
    },
    collectionsListReceived(state, action: PayloadAction<Collection[]>) {
      collectionsAdapter.setAll(state, action.payload);

      // Keep memberships only for collections that still exist.
      const valid = new Set(action.payload.map((c) => c.id));
      for (const key of Object.keys(state.memberships)) {
        if (!valid.has(key)) delete state.memberships[key];
      }

      // Ensure every collection has a membership array.
      for (const c of action.payload) {
        if (!state.memberships[c.id]) state.memberships[c.id] = [];
      }
    },
    collectionUpserted(state, action: PayloadAction<Collection>) {
      const c = action.payload;
      collectionsAdapter.upsertOne(state, c);
      if (!state.memberships[c.id]) state.memberships[c.id] = [];
    },
    collectionDeleted(state, action: PayloadAction<string>) {
      const id = action.payload;
      collectionsAdapter.removeOne(state, id);
      delete state.memberships[id];
    },
    collectionMembersReceived(
      state,
      action: PayloadAction<{ collectionId: string; deviceIds: string[] }>
    ) {
      const { collectionId, deviceIds } = action.payload;
      state.memberships[collectionId] = deviceIds;
      collectionsAdapter.updateOne(state, {
        id: collectionId,
        changes: {
          deviceCount: deviceIds.length,
          updatedAt: new Date().toISOString(),
        },
      });
    },
    collectionAdded(
      state,
      action: PayloadAction<{
        id?: string;
        name: string;
        description?: string;
      }>
    ) {
      const now = new Date().toISOString();
      const id = (action.payload.id ?? createCollectionId()).trim();
      collectionsAdapter.addOne(state, {
        id,
        name: action.payload.name.trim(),
        description: action.payload.description?.trim() ?? "",
        deviceCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      state.memberships[id] = [];
    },
    collectionUpdated(
      state,
      action: PayloadAction<{ id: string; changes: Partial<Collection> }>
    ) {
      const now = new Date().toISOString();
      collectionsAdapter.updateOne(state, {
        id: action.payload.id,
        changes: {
          ...action.payload.changes,
          updatedAt: now,
        },
      });
    },
    collectionRemoved(state, action: PayloadAction<string>) {
      const id = action.payload;
      collectionsAdapter.removeOne(state, id);
      delete state.memberships[id];
    },
    deviceAddedToCollection(
      state,
      action: PayloadAction<{ collectionId: string; deviceId: string }>
    ) {
      const { collectionId, deviceId } = action.payload;
      const id = deviceId.trim();
      if (!id) return;

      const existing = state.memberships[collectionId] ?? [];
      if (!existing.includes(id)) {
        state.memberships[collectionId] = [...existing, id];
        collectionsAdapter.updateOne(state, {
          id: collectionId,
          changes: {
            updatedAt: new Date().toISOString(),
            deviceCount: existing.length + 1,
          },
        });
      }
    },
    deviceRemovedFromCollection(
      state,
      action: PayloadAction<{ collectionId: string; deviceId: string }>
    ) {
      const { collectionId, deviceId } = action.payload;
      const existing = state.memberships[collectionId] ?? [];
      const next = existing.filter((x) => x !== deviceId);
      state.memberships[collectionId] = next;
      collectionsAdapter.updateOne(state, {
        id: collectionId,
        changes: {
          updatedAt: new Date().toISOString(),
          deviceCount: next.length,
        },
      });
    },
  },
});

export const {
  collectionsHydrated,
  collectionsListReceived,
  collectionUpserted,
  collectionDeleted,
  collectionMembersReceived,
  collectionAdded,
  collectionUpdated,
  collectionRemoved,
  deviceAddedToCollection,
  deviceRemovedFromCollection,
} = collectionsSlice.actions;

export default collectionsSlice.reducer;

const selectCollectionsRoot = (state: RootState) => state.collections;

export const collectionsSelectors = collectionsAdapter.getSelectors<RootState>(
  (state) => state.collections
);

export const selectCollectionMemberships = (state: RootState) =>
  state.collections.memberships;

export const selectDeviceIdsForCollection = createSelector(
  [
    selectCollectionMemberships,
    (_: RootState, collectionId: string) => collectionId,
  ],
  (memberships, collectionId) => memberships[collectionId] ?? []
);

export const selectDeviceCountForCollection = createSelector(
  [selectDeviceIdsForCollection],
  (ids) => ids.length
);

// Note: This selector returns IDs only. Pages can join against the devices slice.
export const selectCollectionsStateVersion = createSelector(
  [selectCollectionsRoot],
  (c) => ({ ids: c.ids, memberships: c.memberships })
);
