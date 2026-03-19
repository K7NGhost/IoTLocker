import {
  createEntityAdapter,
  createSelector,
  createSlice,
} from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import type { DeviceSummary } from "../models/DeviceSummary";
import type { RootState } from "./store";

const devicesAdapter = createEntityAdapter<DeviceSummary, string>({
  selectId: (d) => (d.id && d.id.length > 0 ? d.id : d.name),
  sortComparer: (a, b) => a.name.localeCompare(b.name),
});

type DevicesCollectionState = ReturnType<typeof devicesAdapter.getInitialState>;

export type DevicesSource = "real" | "test";

type DevicesState = {
  activeSource: DevicesSource;
  real: DevicesCollectionState;
  test: DevicesCollectionState;
  selectedDeviceId: string | null;
};

const initialState: DevicesState = {
  activeSource: "test",
  real: devicesAdapter.getInitialState(),
  test: devicesAdapter.getInitialState(),
  selectedDeviceId: null,
};

export const devicesSlice = createSlice({
  name: "devices",
  initialState,
  reducers: {
    devicesReceived(state, action: PayloadAction<DeviceSummary[]>) {
      // Bridge-fed list refresh.
      devicesAdapter.setAll(state.real, action.payload);
    },
    testDevicesLoaded(state, action: PayloadAction<DeviceSummary[]>) {
      devicesAdapter.setAll(state.test, action.payload);
    },
    devicesSourceChanged(state, action: PayloadAction<DevicesSource>) {
      state.activeSource = action.payload;
      state.selectedDeviceId = null;
    },
    deviceUpserted(state, action: PayloadAction<DeviceSummary>) {
      // Add to the active collection so it shows up immediately
      if (state.activeSource === "test") {
        devicesAdapter.upsertOne(state.test, action.payload);
      } else {
        devicesAdapter.upsertOne(state.real, action.payload);
      }
    },
    deviceRemoved(state, action: PayloadAction<string>) {
      devicesAdapter.removeOne(state.real, action.payload);
      devicesAdapter.removeOne(state.test, action.payload);
      if (state.selectedDeviceId === action.payload) {
        state.selectedDeviceId = null;
      }
    },
    selectedDeviceChanged(state, action: PayloadAction<string | null>) {
      state.selectedDeviceId = action.payload;
    },
    devicesCleared(state) {
      devicesAdapter.removeAll(state.real);
      devicesAdapter.removeAll(state.test);
      state.activeSource = "test";
      state.selectedDeviceId = null;
    },
  },
});

export const {
  devicesReceived,
  testDevicesLoaded,
  devicesSourceChanged,
  deviceUpserted,
  deviceRemoved,
  selectedDeviceChanged,
  devicesCleared,
} = devicesSlice.actions;

export default devicesSlice.reducer;

const selectDevicesRoot = (state: RootState) => state.devices;

export const selectDevicesSource = (state: RootState) =>
  state.devices.activeSource;

const selectActiveCollection = createSelector(selectDevicesRoot, (devices) =>
  devices.activeSource === "test" ? devices.test : devices.real
);

export const devicesSelectors = devicesAdapter.getSelectors<RootState>(
  selectActiveCollection
);

export const selectSelectedDeviceId = (state: RootState) =>
  state.devices.selectedDeviceId;

export const selectSelectedDevice = (state: RootState) => {
  const id = selectSelectedDeviceId(state);
  return id ? devicesSelectors.selectById(state, id) : undefined;
};
