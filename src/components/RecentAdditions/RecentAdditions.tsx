import React from "react";
import { CalendarPlus, ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";

type RecentDevice = {
  id?: string;
  name: string;
  dateAdded: string;
  image?: string;
};

type Props = {
  devices: RecentDevice[];
};

const RecentAdditions = ({ devices }: Props) => {
  const navigate = useNavigate();

  const handleDeviceClick = (device: RecentDevice) => {
    const target = device.id?.trim() || device.name;
    navigate(`/devicedetails/${encodeURIComponent(target)}`, {
      state: {
        device: {
          id: device.id,
          name: device.name,
        },
        isFavorite: false,
      },
    });
  };
  return (
    <div
      className="
        rounded-2xl border
        bg-white/50 dark:bg-neutral-900/50
        border-neutral-200 dark:border-neutral-800
        shadow-md shadow-black/5
        p-4 w-full
      "
    >
      {/* Title */}
      <div className="mb-3">
        <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          Recent Additions
        </h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          Newly added devices
        </p>
      </div>

      {/* Device List */}
      <div className="flex flex-col gap-3">
        {devices.length === 0 ? (
          <div className="rounded-xl p-3 text-sm text-neutral-600 dark:text-neutral-400 bg-neutral-100/60 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700">
            No devices added yet.
          </div>
        ) : null}
        {devices.map((device) => (
          <div
            key={device.id ?? device.name}
            onClick={() => handleDeviceClick(device)}
            className="
              flex items-center gap-3
              rounded-xl p-3
              bg-neutral-100/60 dark:bg-neutral-900
              border border-neutral-200 dark:border-neutral-700
              shadow-sm hover:shadow-md hover:bg-neutral-100/80 dark:hover:bg-neutral-800/80
              transition cursor-pointer
            "
          >
            {/* Thumbnail */}
            <div
              className="
                h-14 w-14 rounded-xl overflow-hidden
                bg-neutral-300 dark:bg-neutral-900
                flex items-center justify-center
              "
            >
              {device.image ? (
                <img
                  src={device.image}
                  alt={device.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-xs text-neutral-600 dark:text-neutral-400">
                  No Image
                </span>
              )}
            </div>

            {/* Info */}
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {device.name}
              </h3>

              <div className="flex items-center gap-1 mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                <CalendarPlus className="h-3 w-3" />
                <span>Added {device.dateAdded}</span>
              </div>
            </div>

            {/* Open Button */}
            <button
              className="
                p-2 rounded-lg
                bg-neutral-200 dark:bg-neutral-800
                hover:bg-neutral-300 dark:hover:bg-neutral-600
                transition
              "
            >
              <ArrowRight className="h-4 w-4 text-neutral-700 dark:text-neutral-200" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default React.memo(RecentAdditions);
