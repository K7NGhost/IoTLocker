import { Sun, Moon, Menu, Cpu } from "lucide-react";

type HeaderProps = {
  onToggleSidebar: () => void;
  isDarkMode: boolean;
  toggleDarkMode: () => void;
};

const Header = ({
  onToggleSidebar,
  isDarkMode,
  toggleDarkMode,
}: HeaderProps) => {
  return (
    <header
      className="
        sticky z-50
        bg-white dark:bg-neutral-900
        border-b border-neutral-200 dark:border-neutral-800
        shadow-lg shadow-black/5
        h-16 w-full
        flex items-center justify-between
        px-4
      "
    >
      {/* LEFT — Sidebar Toggle + App Name */}
      <div className="flex items-center gap-3">
        <button
          onClick={onToggleSidebar}
          className="
            flex h-10 w-10 items-center justify-center
            rounded-xl
            bg-neutral-200/60 dark:bg-neutral-800/60
            hover:bg-neutral-300 dark:hover:bg-neutral-700
            transition
          "
        >
          <Menu className="h-5 w-5 text-neutral-700 dark:text-neutral-300" />
        </button>

        <div className="flex items-center gap-2">
          <Cpu className="h-6 w-6 text-neutral-700 dark:text-neutral-300" />
          <h1 className="text-lg font-semibold text-neutral-800 dark:text-neutral-100 tracking-tight">
            IoT Device Database
          </h1>
        </div>
      </div>

      {/* RIGHT — Theme Toggle, Notifications, User Menu */}
      <div className="flex items-center gap-3">
        {/* Dark Mode Toggle */}
        <button
          onClick={toggleDarkMode}
          className="
            flex h-10 w-10 items-center justify-center
            rounded-xl transition
            bg-neutral-200/60 dark:bg-neutral-800/60
            hover:bg-neutral-300 dark:hover:bg-neutral-700
          "
        >
          {isDarkMode ? (
            <Sun className="h-5 w-5 text-yellow-300" />
          ) : (
            <Moon className="h-5 w-5 text-neutral-700 dark:text-neutral-300" />
          )}
        </button>
      </div>
    </header>
  );
};

export default Header;
