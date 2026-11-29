import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { KEYBOARD_SHORTCUTS, type ShortcutCategory } from '../../shared/shortcuts';

interface ShortcutsModalProps {
  onClose: () => void;
}

const CATEGORIES: ShortcutCategory[] = [
  'Article Navigation',
  'Mark, Star & Tag',
  'Views & Display',
  'Sidebar Navigation',
  'Jump & Quick Access',
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] rounded-xl border flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-semibold">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-5 h-5 sm:w-4 sm:h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
          {CATEGORIES.map((category) => {
            const items = KEYBOARD_SHORTCUTS.filter((s) => s.category === category);
            return (
              <div key={category}>
                <h3
                  className="text-xs font-semibold pb-2 mb-2 border-b"
                  style={{ color: 'var(--accent)', borderColor: 'var(--border)' }}
                >
                  {category}
                </h3>
                <div className="space-y-1.5">
                  {items.map((item) => (
                    <div
                      key={`${category}-${item.keys.join('-')}`}
                      className="flex items-center justify-between gap-3 py-1 text-xs"
                    >
                      <span style={{ color: 'var(--text-secondary)' }}>{item.description}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.keys.map((part, idx) =>
                          part === 'then' || part === '/' ? (
                            <span key={idx} className="text-[11px] px-0.5" style={{ color: 'var(--text-muted)' }}>
                              {part}
                            </span>
                          ) : (
                            <kbd key={idx}>{part}</kbd>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
