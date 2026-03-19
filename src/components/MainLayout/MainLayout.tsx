import { useEffect, useState } from "react";
import Sidebar from "../Sidebar/Sidebar";
import { Outlet } from "react-router-dom";
import Header from "../Header/Header";
import {
  applyThemePreference,
  loadThemePreference,
  saveThemePreference,
} from "../../utils/uiPrefs";
import {
  isNativeHostAvailable,
  sendBridgeCommand,
} from "../../utils/nativeBridge";

const MainLayout = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const persisted = loadThemePreference();
    if (persisted) return persisted === "dark";
    return document.documentElement.classList.contains("dark");
  });

  useEffect(() => {
    const theme = isDarkMode ? "dark" : "light";
    applyThemePreference(theme);
    saveThemePreference(theme);
    if (isNativeHostAvailable()) {
      void sendBridgeCommand("set_theme", { theme });
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => !prev);
  };

  return (
    <div className="flex flex-col min-h-screen">
      <Header
        onToggleSidebar={() => setIsSidebarOpen(true)}
        isDarkMode={isDarkMode}
        toggleDarkMode={toggleDarkMode}
      />

      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

      <main className="flex-1 p-4">
        <Outlet />
      </main>
    </div>
  );
};

export default MainLayout;
