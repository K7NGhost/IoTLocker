import { useId } from "react";

export type PopupAction = {
  label: string;
  onClick: () => void;
  variant?: "primary" | "danger" | "neutral";
};

type PopupDialogProps = {
  isOpen: boolean;
  title?: string;
  message: string;
  actions: PopupAction[];
  onClose?: () => void;
};

const variantClasses: Record<NonNullable<PopupAction["variant"]>, string> = {
  primary:
    "bg-blue-600 text-white hover:bg-blue-700 shadow-md shadow-blue-900/20",
  danger:
    "bg-red-600 text-white hover:bg-red-700 shadow-md shadow-red-900/20",
  neutral:
    "bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-600",
};

export default function PopupDialog({
  isOpen,
  title = "Notice",
  message,
  actions,
  onClose,
}: PopupDialogProps) {
  const titleId = useId();
  if (!isOpen) return null;

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-[1000] flex items-center justify-center"
      onClick={() => onClose?.()}
    >
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3
          id={titleId}
          className="text-xl font-semibold text-neutral-900 dark:text-neutral-100"
        >
          {title}
        </h3>
        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
          {message}
        </p>
        <div className="mt-6 flex justify-end gap-2">
          {actions.map((action) => {
            const variant = action.variant ?? "neutral";
            return (
              <button
                key={action.label}
                onClick={action.onClick}
                className={`px-4 py-2 rounded-xl text-sm font-medium transition ${variantClasses[variant]}`}
              >
                {action.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
