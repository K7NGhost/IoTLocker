import {
  Boxes,
  LayoutDashboard,
  Package,
  Settings,
  Share2,
  ArrowLeftRight,
} from "lucide-react";
import { NavLink } from "react-router-dom";

type SidebarProps = {
  isOpen: boolean;
  onClose: () => void;
};

const navItems = [
  { label: "Dashboard", icon: LayoutDashboard, to: "/" },
  { label: "Device List", icon: Package, to: "devicelist" },
  { label: "Collections", icon: Boxes, to: "/collections" },
  { label: "Relationships", icon: Share2, to: "/relationships" },
  { label: "Export / Import", icon: ArrowLeftRight, to: "/transfer" },
];

const Sidebar = ({ isOpen, onClose }: SidebarProps) => {
  return (
    <>
      {/* Background Overlay (optional) */}
      {isOpen && (
        <div
          className="fixed inset-x-0 bottom-0 top-6 z-40 bg-black/30"
          onClick={onClose}
        />
      )}

      {/* Sidebar Drawer */}
      <aside
        className={`
          fixed left-0 top-6 z-50 h-[calc(100%-1.5rem)] w-64
          rounded-r-2xl border-r
          bg-neutral-50 dark:bg-neutral-900
          border-neutral-200 dark:border-neutral-800
          shadow-lg shadow-black/20
          transition-transform duration-200
          ${isOpen ? "translate-x-0" : "-translate-x-full"}
        `}
      >
        {/* Title */}
        <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-800">
          <h1 className="text-lg font-semibold text-neutral-800 dark:text-neutral-100">
            IoTLocker
          </h1>
          <button
            onClick={onClose}
            className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition"
          >
            ✕
          </button>
        </div>

        {/* Nav Items */}
        <nav className="flex flex-col gap-1 p-3">
          {navItems.map(({ label, icon: Icon, to }) => (
            <NavLink
              key={label}
              to={to}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-2 rounded-xl text-sm transition
                ${
                  isActive
                    ? "bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white"
                    : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800"
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        {/* Bottom Section */}
        <div className="absolute bottom-0 left-0 right-0 p-3 border-t border-neutral-200 dark:border-neutral-800">
          <NavLink
            to="/settings"
            onClick={onClose}
            className={({ isActive }) =>
              `flex items-center gap-3 px-4 py-2 rounded-xl text-sm transition
              ${
                isActive
                  ? "bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white"
                  : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800"
              }`
            }
          >
            <Settings className="h-5 w-5" />
            <span>Settings</span>
          </NavLink>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
