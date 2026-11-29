import React from 'react';

export interface ToastItem {
  id: number;
  message: string;
}

interface ToastStackProps {
  toasts: ToastItem[];
  activeChord: string | null;
}

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, activeChord }) => {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 pointer-events-none">
      {activeChord && (
        <div
          className="toast-enter px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-2 shadow-lg"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--accent)',
            color: 'var(--text-primary)',
          }}
        >
          <kbd>{activeChord}</kbd>
          <span style={{ color: 'var(--text-muted)' }}>
            then <kbd>a</kbd> All · <kbd>f</kbd> Starred · <kbd>l</kbd> Read Later · <kbd>d</kbd> Dashboard · <kbd>u</kbd> Feeds · <kbd>t</kbd> Folders/Tags
          </span>
        </div>
      )}

      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="toast-enter px-3.5 py-2 rounded-lg border text-xs font-medium shadow-md"
          style={{
            backgroundColor: 'var(--text-primary)',
            color: 'var(--bg-canvas)',
            borderColor: 'transparent',
          }}
        >
          {toast.message}
        </div>
      ))}
    </div>
  );
};
