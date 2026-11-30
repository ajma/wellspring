import React from 'react';
import { Undo2 } from 'lucide-react';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  message: string;
  action?: ToastAction;
}

interface ToastStackProps {
  toasts: ToastItem[];
  activeChord: string | null;
  onDismiss?: (id: number) => void;
}

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, activeChord, onDismiss }) => {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 pointer-events-none max-w-[calc(100vw-2rem)]">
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
          className="toast-enter pointer-events-auto px-3.5 py-2 rounded-lg border text-xs font-medium shadow-md flex items-center gap-3"
          style={{
            backgroundColor: 'var(--text-primary)',
            color: 'var(--bg-canvas)',
            borderColor: 'transparent',
          }}
        >
          <span>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.onClick();
                onDismiss?.(toast.id);
              }}
              className="px-2 py-0.5 rounded font-semibold inline-flex items-center gap-1 cursor-pointer transition-opacity hover:opacity-85 shrink-0"
              style={{
                backgroundColor: 'var(--accent)',
                color: '#ffffff',
              }}
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{toast.action.label}</span>
            </button>
          )}
        </div>
      ))}
    </div>
  );
};
