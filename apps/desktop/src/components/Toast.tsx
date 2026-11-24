export type ToastState = { id: number; text: string; undo?: () => void } | null;

export function Toast({ toast, onUndo }: { toast: ToastState; onUndo: () => void }) {
  return (
    <div className={`toast${toast ? " show" : ""}`} role="status" aria-live="polite">
      <span>{toast?.text}</span>
      {toast?.undo && (
        <button type="button" onClick={onUndo}>
          Undo
        </button>
      )}
    </div>
  );
}
