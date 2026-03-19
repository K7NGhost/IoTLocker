import { useNavigate } from "react-router-dom";
import { X, Calendar, Star, Tag } from "lucide-react";
import { filterDisplayTags } from "../../utils/deviceIcon";

type DeviceSummaryProps = {
  isOpen: boolean;
  onClose: () => void;
  device: {
    id?: string;
    name: string;
    manufacturer: string;
    description: string;
    tags: string[];
    dateAdded: string;
    hasDatasheet: boolean;
    modelNumber?: string | null;
    markdownNotes?: string | null;
    relatedDevices?: Array<{
      name: string;
      relationship: string;
      type: string;
    }>;
  };
  isFavorite: boolean;
  onFavoriteToggle: (deviceKey: string, isFavorite: boolean) => void;
};

const DeviceSummary = ({
  isOpen,
  onClose,
  device,
  isFavorite,
  onFavoriteToggle,
}: DeviceSummaryProps) => {
  const navigate = useNavigate();

  const formattedDateAdded = (() => {
    const date = new Date(device.dateAdded);
    if (Number.isNaN(date.getTime())) return device.dateAdded;

    return new Intl.DateTimeFormat("en-US", {
      month: "2-digit",
      day: "2-digit",
      year: "2-digit",
    }).format(date);
  })();

  const handleViewDetails = () => {
    console.log("DEVICE SUMMARY - NAVIGATING WITH DEVICE:", device);
    console.log("DEVICE SUMMARY - markdownNotes:", device.markdownNotes);
    const target = (device.id?.trim() || device.name).trim();
    navigate(`/devicedetails/${encodeURIComponent(target)}`, {
      state: { device, isFavorite },
    });
  };

  const handleFavoriteClick = () => {
    const key = (device.id?.trim() || device.name).trim();
    onFavoriteToggle(key, !isFavorite);
  };

  if (!isOpen) return null;

  return (
    <div
      data-modal="true"
      className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="
          rounded-2xl border
          bg-white dark:bg-neutral-900
          border-neutral-200 dark:border-neutral-800
          shadow-xl shadow-black/20
          w-full max-w-2xl max-h-[85vh]
          flex flex-col
        "
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 px-6 py-4">
          <div className="flex items-start justify-between">
            <div className="flex-1">
              <div className="flex items-center gap-3">
                <h2 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
                  {device.name}
                </h2>
                <button
                  onClick={handleFavoriteClick}
                  className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                  aria-label={
                    isFavorite ? "Remove from favorites" : "Add to favorites"
                  }
                >
                  <Star
                    className={`h-5 w-5 transition-all ${
                      isFavorite
                        ? "fill-yellow-400 text-yellow-400"
                        : "text-neutral-400 dark:text-neutral-500"
                    }`}
                  />
                </button>
              </div>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
                {device.manufacturer}
              </p>
            </div>
            <button
              onClick={onClose}
              className="
                p-2 rounded-xl
                bg-neutral-100 hover:bg-neutral-200
                dark:bg-neutral-800 dark:hover:bg-neutral-700
                text-neutral-600 dark:text-neutral-400
                transition
              "
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6 overflow-y-auto min-h-0 flex-1">
          {/* Model Number */}
          {device.modelNumber && (
            <div className="flex flex-wrap items-start gap-2">
              <span className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
                Model Number:
              </span>
              <span className="text-sm text-neutral-700 dark:text-neutral-300 min-w-0 wrap-break-word">
                {device.modelNumber}
              </span>
            </div>
          )}

          {/* Description */}
          <div>
            <h3 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300 mb-2">
              Description
            </h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed whitespace-pre-wrap wrap-break-word">
              {device.description}
            </p>
          </div>

          {/* Tags */}
          <div>
            <h3 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300 mb-2 flex items-center gap-2">
              <Tag className="h-4 w-4" />
              Tags
            </h3>
            <div className="flex flex-wrap gap-2">
              {filterDisplayTags(device.tags).map((tag) => (
                <span
                  key={tag}
                  className="
                    px-3 py-1 rounded-lg text-xs
                    bg-neutral-200 text-neutral-700
                    dark:bg-neutral-800 dark:text-neutral-300
                  "
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          {/* Divider */}
          <div className="h-px bg-neutral-200 dark:bg-neutral-800" />

          {/* Info Grid */}
          <div className="grid grid-cols-2 gap-4">
            <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
              <Calendar className="h-4 w-4" />
              <div>
                <p className="text-xs text-neutral-500 dark:text-neutral-500">
                  Date Added
                </p>
                <p className="font-medium text-neutral-700 dark:text-neutral-300">
                  {formattedDateAdded}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-neutral-200 dark:border-neutral-800 px-6 py-4">
          <button
            onClick={handleViewDetails}
            className="
              w-full py-2.5 rounded-xl text-sm font-medium
              bg-blue-600 hover:bg-blue-700
              text-white
              shadow-md shadow-blue-900/20
              transition
            "
          >
            View Details
          </button>
        </div>
      </div>
    </div>
  );
};

export default DeviceSummary;
