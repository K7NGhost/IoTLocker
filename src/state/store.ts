import { configureStore } from "@reduxjs/toolkit";
import devicesReducer from "./devicesSlice";
import collectionsReducer from "./collectionsSlice";
import {
  loadCollectionsState,
  saveCollectionsState,
} from "./collectionsPersistence";

const preloadedCollections = loadCollectionsState();

export const store = configureStore({
  reducer: {
    devices: devicesReducer,
    collections: collectionsReducer,
  },
  preloadedState: preloadedCollections
    ? {
        collections: preloadedCollections,
      }
    : undefined,
});

store.subscribe(() => {
  try {
    saveCollectionsState(store.getState().collections);
  } catch {
    // ignore persistence errors
  }
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
