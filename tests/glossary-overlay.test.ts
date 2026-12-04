import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  REGION_DEFINITIONS,
  computeLabelPositions,
  isGlossaryOverlayToggle,
  type MeasuredRegion,
} from '../src/client/components/DevGlossaryOverlay';

describe('DevGlossaryOverlay shortcut matching', () => {
  it('matches Alt+Shift+G across platforms (including macOS Option+Shift+G e.code)', () => {
    expect(
      isGlossaryOverlayToggle({
        altKey: true,
        shiftKey: true,
        ctrlKey: false,
        metaKey: false,
        code: 'KeyG',
        key: 'G',
      })
    ).toBe(true);

    // macOS Option+Shift+G produces a dead/special character in e.key, while e.code stays KeyG
    expect(
      isGlossaryOverlayToggle({
        altKey: true,
        shiftKey: true,
        ctrlKey: false,
        metaKey: false,
        code: 'KeyG',
        key: '˝',
      })
    ).toBe(true);
  });

  it('rejects conflicting or partial key combinations', () => {
    const cases = [
      { altKey: false, shiftKey: true, ctrlKey: true, metaKey: false, code: 'KeyG', key: 'G' },
      { altKey: false, shiftKey: true, ctrlKey: false, metaKey: true, code: 'KeyG', key: 'G' },
      { altKey: true, shiftKey: false, ctrlKey: false, metaKey: false, code: 'KeyG', key: 'g' },
      { altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, code: 'KeyG', key: 'g' },
      { altKey: true, shiftKey: true, ctrlKey: false, metaKey: false, code: 'KeyK', key: 'K' },
    ];
    for (const c of cases) {
      expect(isGlossaryOverlayToggle(c)).toBe(false);
    }
  });
});

describe('DevGlossaryOverlay label placement', () => {
  it('separates overlapping top-left corners and keeps pills within the viewport', () => {
    const regions: MeasuredRegion[] = [
      {
        id: 'Workspace Frame#1',
        label: 'Workspace Frame',
        group: 'shell',
        anchor: 'top-left',
        rect: { left: 68, top: 40, width: 1200, height: 800 },
      },
      {
        id: 'Sidebar#1',
        label: 'Sidebar',
        group: 'shell',
        anchor: 'top-left',
        rect: { left: 68, top: 40, width: 256, height: 800 },
      },
      {
        id: 'Sidebar Header#1',
        label: 'Sidebar Header',
        group: 'sidebar',
        anchor: 'top-left',
        rect: { left: 68, top: 40, width: 256, height: 48 },
      },
    ];

    const placed = computeLabelPositions(regions, { width: 1280, height: 850 });
    const list = Array.from(placed.values());
    expect(list).toHaveLength(3);

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      expect(a.left).toBeGreaterThanOrEqual(6);
      expect(a.top).toBeGreaterThanOrEqual(6);
      expect(a.left + a.width).toBeLessThanOrEqual(1280 - 6);
      expect(a.top + a.height).toBeLessThanOrEqual(850 - 6);

      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const overlaps = !(
          a.left + a.width <= b.left ||
          b.left + b.width <= a.left ||
          a.top + a.height <= b.top ||
          b.top + b.height <= a.top
        );
        expect(overlaps).toBe(false);
      }
    }
  });
});

describe('DevGlossaryOverlay glossary sync invariant', () => {
  it('only defines region names that exist as canonical terms in GLOSSARY.md', () => {
    const glossary = readFileSync(resolve(process.cwd(), 'GLOSSARY.md'), 'utf8');
    for (const term of Object.keys(REGION_DEFINITIONS)) {
      expect(glossary).toContain(`**${term}**:`);
    }
  });
});
