import { useEffect, useState } from "react";
import { acceleratorFromEvent, prettyShortcut } from "../native.ts";

export function ShortcutField({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (accelerator: string) => Promise<string | null> }) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!recording) return;
    const onKey = async (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecording(false);
        return;
      }
      const accelerator = acceleratorFromEvent(e);
      if (!accelerator) {
        if (!["Meta", "Alt", "Shift", "Control"].includes(e.key)) setError("Use at least one of ⌘ ⌥ ⌃ ⇧ with a key.");
        return;
      }
      setRecording(false);
      setError((await onChange(accelerator)) ?? "");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onChange, recording]);

  return (
    <div className="setting-row">
      <div className="setting-text">
        <b>{label}</b>
        <span>{error || hint}</span>
      </div>
      <button type="button" className={`shortcut${recording ? " recording" : ""}${error ? " invalid" : ""}`} onClick={() => { setError(""); setRecording((r) => !r); }}>
        {recording ? "Press keys…" : prettyShortcut(value)}
      </button>
    </div>
  );
}
