import { useEffect, useMemo } from "react";
import LastLookedAt from "../../components/LastLookedAt/LastLookedAt";
import RecentAdditions from "../../components/RecentAdditions/RecentAdditions";
import Favorites from "../../components/Favorites/Favorites";
import { getDeviceImage } from "../../utils/deviceIcon";
import { useAppDispatch, useAppSelector } from "../../state/hooks";
import {
  devicesSelectors,
  selectDevicesSource,
  testDevicesLoaded,
} from "../../state/devicesSlice";
import { testDevices } from "../../state/testDevices";
import { getLastViewedById } from "../../utils/lastViewed";
import { formatShortDate } from "../../utils/relativeTime";

const DashboardPage = () => {
  const dispatch = useAppDispatch();
  const activeSource = useAppSelector(selectDevicesSource);
  const deviceSummaries = useAppSelector(devicesSelectors.selectAll);

  // Ensure the dashboard is populated in "test" mode.
  useEffect(() => {
    if (activeSource === "test") {
      dispatch(testDevicesLoaded(testDevices));
    }
  }, [activeSource, dispatch]);

  const favorites = useMemo(() => {
    return deviceSummaries
      .filter((d) => Boolean(d.isFavorite))
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      )
      .slice(0, 6)
      .map((d) => ({
        id: d.id,
        name: d.name,
        favoritedOn: formatShortDate(d.updatedAt || d.createdAt),
        image: getDeviceImage(d.tags),
      }));
  }, [deviceSummaries]);

  const recentAdditions = useMemo(() => {
    return [...deviceSummaries]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      .slice(0, 3)
      .map((d) => ({
        id: d.id,
        name: d.name,
        dateAdded: formatShortDate(d.createdAt),
        image: getDeviceImage(d.tags),
      }));
  }, [deviceSummaries]);

  const lastLookedAt = useMemo(() => {
    const map = getLastViewedById();

    const toDevice = (key: string) =>
      deviceSummaries.find((d) => d.id === key || d.name === key);

    return Object.entries(map)
      .map(([key, ts]) => ({ key, ts, device: toDevice(key) }))
      .filter((x) => Boolean(x.device))
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 3)
      .map((x) => ({
        id: x.device!.id,
        name: x.device!.name,
        lastViewed: formatShortDate(x.ts),
        image: getDeviceImage(x.device!.tags),
      }));
  }, [deviceSummaries]);

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header */}
      <div
        className="
          rounded-2xl border
          bg-white/50 dark:bg-neutral-900/50
          border-neutral-200 dark:border-neutral-800
          shadow-md shadow-black/5
          p-4
        "
      >
        <div>
          <h2 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
            Dashboard
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
            Overview of your IoT device collection
          </p>
        </div>
      </div>

      {/* Dashboard Content */}
      <div className="flex flex-col lg:flex-row gap-6 w-full">
        {/* LEFT SIDE — Favorites (full vertical height) */}
        <div className="flex-1 min-w-[300px] flex">
          <Favorites devices={favorites} />
        </div>

        {/* RIGHT SIDE — Two stacked components */}
        <div className="flex flex-col flex-1 gap-6 min-w-[300px]">
          <LastLookedAt devices={lastLookedAt} />

          <RecentAdditions devices={recentAdditions} />
        </div>
      </div>
    </div>
  );
};

export default DashboardPage;
