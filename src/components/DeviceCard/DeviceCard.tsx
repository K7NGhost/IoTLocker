import { Calendar, Star, ChevronDown, ChevronUp } from "lucide-react";
import React, { useState, useEffect } from "react";
import { getTagColor } from "../../components/DeviceCard/TagColors";

type DeviceCardProps = {
  id?: string;
  name: string;
  manufacturer: string;
  description: string;
  tags: string[];
  dateAdded: string;
  hasDatasheet: boolean;
  isFavorite?: boolean;
  showRelationCheckbox?: boolean;
  isSelectedForRelation?: boolean;
  image?: string;
  onRelationToggle?: (name: string, isSelected: boolean) => void;
  onFavoriteToggle?: (deviceKey: string, isFavorite: boolean) => void;
  onClick?: () => void;
  onContextMenu?: (
    e: React.MouseEvent,
    deviceId: string,
    deviceName: string
  ) => void;
};

// tag color mapping moved to `src/components/TagColors.ts`

const DeviceCard = ({
  id,
  name,
  manufacturer,
  description,
  tags,
  dateAdded,
  isFavorite = false,
  showRelationCheckbox = false,
  isSelectedForRelation = false,
  image,
  onRelationToggle,
  onFavoriteToggle,
  onClick,
  onContextMenu,
}: DeviceCardProps) => {
  const [favorite, setFavorite] = useState(isFavorite);
  const [expandedTags, setExpandedTags] = useState(false);
  const deviceId = (id?.trim() || name).trim();

  // Sync local state with prop changes
  useEffect(() => {
    setFavorite(isFavorite);
  }, [isFavorite]);

  const handleFavoriteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newFavoriteState = !favorite;
    setFavorite(newFavoriteState);
    onFavoriteToggle?.(deviceId, newFavoriteState);
  };

  const handleRelationCheckboxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newSelectedState = !isSelectedForRelation;
    onRelationToggle?.(name, newSelectedState);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onContextMenu?.(e, deviceId, name);
  };

  const formatShortDate = (value: string) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleDateString("en-US", {
      month: "2-digit",
      day: "2-digit",
      year: "2-digit",
    });
  };

  return (
    <div
      onClick={onClick}
      onContextMenu={handleContextMenu}
      className="
        rounded-2xl border overflow-hidden
        bg-white dark:bg-neutral-900
        border-neutral-200 dark:border-neutral-800
        shadow-md shadow-black/5
        p-4 w-80 min-h-80
        transition hover:shadow-lg hover:shadow-black/10
        relative
        cursor-pointer
        flex flex-col
        focus:outline-none focus-visible:ring-2 focus-visible:ring-black/10
      "
    >
      {/* Favorite Star */}
      <button
        onClick={handleFavoriteClick}
        className="
          absolute top-3 left-3 p-1.5 rounded-lg
          bg-white/80 dark:bg-neutral-900
          hover:bg-white dark:hover:bg-neutral-700
          transition-all
          z-10
        "
        aria-label={favorite ? "Remove from favorites" : "Add to favorites"}
      >
        <Star
          className={`h-5 w-5 transition-all ${
            favorite
              ? "fill-yellow-400 text-yellow-400"
              : "text-neutral-400 dark:text-neutral-500"
          }`}
        />
      </button>

      {/* Relation Checkbox */}
      {showRelationCheckbox && (
        <button
          onClick={handleRelationCheckboxClick}
          className="
            absolute top-3 right-3 p-1.5 rounded-lg
            bg-white/80 dark:bg-neutral-800/80
            hover:bg-white dark:hover:bg-neutral-700
            transition-all
            z-10
          "
          aria-label={
            isSelectedForRelation
              ? "Remove from relation selection"
              : "Add to relation selection"
          }
        >
          <div
            className={`
              h-5 w-5 rounded border-2 flex items-center justify-center
              transition-all
              ${
                isSelectedForRelation
                  ? "bg-blue-500 border-blue-500"
                  : "border-neutral-400 dark:border-neutral-500"
              }
            `}
          >
            {isSelectedForRelation && (
              <svg
                className="h-3.5 w-3.5 text-white"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path d="M5 13l4 4L19 7" />
              </svg>
            )}
          </div>
        </button>
      )}

      {/* Device icon (top-right) */}
      {image && (
        <div
          className={`
            absolute right-3 z-0
            ${showRelationCheckbox ? "top-14" : "top-3"}
            h-8 w-8 rounded-xl
            bg-white/80 dark:bg-neutral-800/80
            border border-neutral-200/70 dark:border-neutral-700/70
            flex items-center justify-center
          `}
          aria-hidden
        >
          <img src={image} alt={name} className="h-5 w-5 object-contain" />
        </div>
      )}

      {/* Title */}
      <div className="mt-8">
        <div className="flex-1 min-w-0 mr-2">
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100 leading-tight truncate">
            {name}
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 truncate">
            {manufacturer}
          </p>
        </div>
      </div>

      {/* Description */}
      <p className="mt-3 text-sm text-neutral-700 dark:text-neutral-300 line-clamp-2 shrink-0 wrap-break-word overflow-hidden">
        {description}
      </p>

      {/* Tags */}
      <div className="mt-3">
        <div
          className={`flex flex-wrap gap-2 ${
            !expandedTags && tags.length > 9 ? "max-h-24 overflow-hidden" : ""
          }`}
        >
          {tags.slice(0, expandedTags ? tags.length : 9).map((tag) => {
            const colors = getTagColor(tag);
            return (
              <span
                key={tag}
                className={`
                  px-3 py-1 rounded-lg text-xs
                  border-2 ${colors.lightBorder} ${colors.darkBorder} ${colors.lightBg} ${colors.lightText} ${colors.darkBg} ${colors.darkText}
                  truncate max-w-[100px]
                `}
              >
                {tag}
              </span>
            );
          })}
        </div>
        {tags.length > 9 && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              setExpandedTags(!expandedTags);
            }}
            className="
                mt-2 w-full px-2 py-1 rounded-lg text-xs
                bg-neutral-200 text-neutral-700
                dark:bg-neutral-800 dark:text-neutral-300
                hover:bg-neutral-300 dark:hover:bg-neutral-700
                transition-colors
                flex items-center justify-center gap-1
              "
          >
            {expandedTags ? (
              <>
                <ChevronUp className="h-4 w-4" />
                Collapse
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" />
                Show {tags.length - 9} more
              </>
            )}
          </button>
        )}
      </div>

      {/* Date (full-width bottom row) */}
      <div
        className="
          mt-auto
          -mx-4 px-4 py-3
          border-t border-neutral-200 dark:border-neutral-800
          text-sm text-neutral-600 dark:text-neutral-400
          flex items-center justify-center gap-2
        "
      >
        <Calendar className="h-4 w-4 shrink-0" />
        <span className="tabular-nums">{formatShortDate(dateAdded)}</span>
      </div>
    </div>
  );
};

export default DeviceCard;
