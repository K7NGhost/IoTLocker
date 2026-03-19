const Titlebar = () => {
  return (
    <div className="app-titlebar sticky top-0 z-[60] h-6 px-3 flex items-center justify-between bg-white dark:bg-neutral-900">
      <div className="flex items-center gap-2">
        <img
          src="/Square44x44Logo.scale-200.png"
          alt="IoTLocker"
          className="h-4 w-4"
        />
        <span className="text-xs font-medium text-neutral-700 dark:text-neutral-200">
          IoTLocker
        </span>
      </div>
    </div>
  );
};

export default Titlebar;
