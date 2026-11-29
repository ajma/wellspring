import { describe, expect, it } from 'vitest';
import {
  SWIPE_DISTANCE_THRESHOLD_PX,
  SWIPE_FLICK_DISTANCE_PX,
  evaluateHorizontalSwipe,
} from '../src/client/hooks/useHorizontalSwipe';

describe('evaluateHorizontalSwipe', () => {
  it('triggers next on left swipe past distance threshold when hasNext is true', () => {
    expect(
      evaluateHorizontalSwipe({
        dx: -SWIPE_DISTANCE_THRESHOLD_PX,
        elapsedMs: 400,
        hasPrev: true,
        hasNext: true,
      })
    ).toEqual({ direction: 'next' });
  });

  it('triggers prev on right swipe past distance threshold when hasPrev is true', () => {
    expect(
      evaluateHorizontalSwipe({
        dx: SWIPE_DISTANCE_THRESHOLD_PX,
        elapsedMs: 400,
        hasPrev: true,
        hasNext: true,
      })
    ).toEqual({ direction: 'prev' });
  });

  it('triggers on fast shorter flicks past velocity threshold', () => {
    expect(
      evaluateHorizontalSwipe({
        dx: -SWIPE_FLICK_DISTANCE_PX - 4,
        elapsedMs: 70,
        hasPrev: true,
        hasNext: true,
      })
    ).toEqual({ direction: 'next' });
  });

  it('ignores short slow drags and unavailable directions', () => {
    expect(
      evaluateHorizontalSwipe({
        dx: -30,
        elapsedMs: 300,
        hasPrev: true,
        hasNext: true,
      })
    ).toEqual({ direction: null });

    expect(
      evaluateHorizontalSwipe({
        dx: -120,
        elapsedMs: 200,
        hasPrev: true,
        hasNext: false,
      })
    ).toEqual({ direction: null });

    expect(
      evaluateHorizontalSwipe({
        dx: 120,
        elapsedMs: 200,
        hasPrev: false,
        hasNext: true,
      })
    ).toEqual({ direction: null });
  });
});
