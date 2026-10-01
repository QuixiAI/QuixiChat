/** Inline stroke icons for the application shell. Decorative only: every
 * icon is hidden from assistive technology and sits beside visible text. */
export type IconName =
  | "chat" | "plus" | "search" | "upload" | "plug" | "file" | "sparkles"
  | "shuffle" | "download" | "pulse" | "sliders" | "shield";

const PATHS: Record<IconName, string> = {
  chat: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4z",
  plus: "M12 5v14M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  upload: "M12 16V4M6 10l6-6 6 6M4 20h16",
  plug: "M9 2v6M15 2v6M5 8h14l-1 5a6 6 0 0 1-12 0zM12 19v3",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6",
  sparkles: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  shuffle: "M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5",
  download: "M12 4v12M6 10l6 6 6-6M4 20h16",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  sliders: "M4 6h16M4 12h16M4 18h16M8 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M16 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M10 18m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={className ? `icon ${className}` : "icon"} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
