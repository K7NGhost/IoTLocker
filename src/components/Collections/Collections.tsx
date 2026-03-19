import React, { useState } from "react";
import { FolderOpen, Trash2 } from "lucide-react";
import { motion } from "framer-motion";
import PopupDialog from "../PopupDialog/PopupDialog";

type Collection = {
  id: string;
  name: string;
  description: string;
  deviceCount: number;
  lastUpdated: string;
  category?: string;
};

type CollectionsProps = {
  collections: Collection[];
  onCollectionClick?: (collection: Collection) => void;
  onDeleteCollection?: (collectionId: string) => void;
};

const Collections = ({
  collections,
  onCollectionClick,
  onDeleteCollection,
}: CollectionsProps) => {
  const [deleteTarget, setDeleteTarget] = useState<Collection | null>(null);

  const handleDelete = (e: React.MouseEvent, collection: Collection) => {
    e.stopPropagation();
    if (onDeleteCollection) {
      setDeleteTarget(collection);
    }
  };

  if (collections.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <FolderOpen className="h-16 w-16 text-neutral-300 dark:text-neutral-700 mb-4" />
        <p className="text-neutral-500 dark:text-neutral-400 text-lg mb-2">
          No collections yet
        </p>
        <p className="text-neutral-400 dark:text-neutral-500 text-sm">
          Create your first collection to organize your devices
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      <PopupDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete collection"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.name}"?`
            : ""
        }
        actions={[
          {
            label: "Cancel",
            onClick: () => setDeleteTarget(null),
          },
          {
            label: "Delete",
            variant: "danger",
            onClick: () => {
              if (deleteTarget) {
                onDeleteCollection?.(deleteTarget.id);
              }
              setDeleteTarget(null);
            },
          },
        ]}
        onClose={() => setDeleteTarget(null)}
      />
      {collections.map((collection) => (
        <motion.div
          key={collection.id}
          whileHover={{
            scale: 1.02,
            y: -4,
          }}
          transition={{
            type: "spring",
            stiffness: 260,
            damping: 20,
          }}
          onClick={() => onCollectionClick?.(collection)}
          className="
            rounded-2xl border
            bg-white dark:bg-neutral-900
            border-neutral-200 dark:border-neutral-800
            shadow-md shadow-black/5
            p-5
            cursor-pointer
            transition hover:shadow-lg hover:shadow-black/10
            group
          "
        >
          <div className="flex items-start justify-between mb-3">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900/30">
                <FolderOpen className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  {collection.name}
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {collection.deviceCount}{" "}
                  {collection.deviceCount === 1 ? "device" : "devices"}
                </p>
              </div>
            </div>
            {onDeleteCollection && (
              <button
                onClick={(e) => handleDelete(e, collection)}
                className="
                  opacity-0 group-hover:opacity-100
                  p-2 rounded-lg
                  hover:bg-red-100 dark:hover:bg-red-900/20
                  transition-all
                "
                aria-label={`Delete ${collection.name}`}
              >
                <Trash2 className="h-4 w-4 text-red-600 dark:text-red-400" />
              </button>
            )}
          </div>

          <p className="text-sm text-neutral-600 dark:text-neutral-400 mb-4 line-clamp-2 min-h-10">
            {collection.description || "No description"}
          </p>

          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>Last updated</span>
            <span className="font-medium">{collection.lastUpdated}</span>
          </div>
        </motion.div>
      ))}
    </div>
  );
};

export default Collections;
