import { beforeEach, expect, it, vi } from 'vitest';

import { useSwipePager } from './swipe-pager';

const runtime = vi.hoisted(() => ({
  setPage: vi.fn(),
  rn: [] as (() => void)[],
  timing: vi.fn(),
  reduce: false,
}));

vi.mock('react', () => ({
  useCallback: (fn: unknown) => fn,
  useRef: (current: unknown) => ({ current }),
  useState: (initial: number) => [initial, runtime.setPage],
}));
vi.mock('react-native', () => ({
  useWindowDimensions: () => ({ width: 400 }),
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('react-native-gesture-handler', () => ({ usePanGesture: (config: unknown) => config }));
vi.mock('react-native-worklets', () => ({
  scheduleOnUI: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => runtime.rn.push(() => fn(...args)),
}));
vi.mock('react-native-reanimated', () => ({
  default: {},
  useSharedValue: (initial: unknown) => {
    let value = initial;
    return { get: () => value, set: (next: unknown) => { value = next; } };
  },
  useDerivedValue: (get: () => unknown) => ({ get }),
  cancelAnimation: vi.fn(),
  withTiming: (target: number, config: unknown, finish: (done: boolean) => void) => {
    runtime.timing(target, config, finish);
    if (runtime.reduce) finish(true);
    return target;
  },
}));
vi.mock('@/constants/theme', () => ({ horizontalClip: {} }));
vi.mock('@/lib/motion', () => ({ nativeTiming: { duration: 180, reduceMotion: 'system' } }));

function setup(options?: Parameters<typeof useSwipePager>[1]) {
  const onPageChange = vi.fn();
  // React hooks above are synchronous stubs; this exercises the pager's event handlers.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const pager = useSwipePager(0, { pageCount: 3, onPageChange, ...options });
  const gesture = pager.gesture as unknown as {
    enabled: { get(): boolean };
    onActivate(): void;
    onUpdate(event: { translationX: number }): void;
    onDeactivate(event: { translationX: number; velocityX: number; canceled: boolean }): void;
  };
  return { ...pager, gesture, onPageChange };
}

function flushRN() {
  for (const run of runtime.rn.splice(0)) run();
}

beforeEach(() => {
  vi.clearAllMocks();
  runtime.rn.length = 0;
  runtime.reduce = false;
});

it('activates a tapped page before the slide ends without replaying duplicate requests', () => {
  const pager = setup();
  pager.turnTo(2);
  pager.turnTo(2);
  flushRN();
  expect(runtime.setPage).toHaveBeenCalledExactlyOnceWith(2);
  expect(pager.onPageChange).toHaveBeenCalledExactlyOnceWith(2);
  expect(runtime.timing).toHaveBeenCalledTimes(1);
  expect(pager.gesture.enabled.get()).toBe(false);
  runtime.timing.mock.lastCall![2](true);
  expect(pager.gesture.enabled.get()).toBe(true);
  flushRN();
  expect(pager.onPageChange).toHaveBeenCalledTimes(1);
});

it('does not apply an old queued selection after a route jump', () => {
  const pager = setup();
  pager.turnTo(1);
  pager.jumpTo(2);
  flushRN();
  expect(runtime.setPage).toHaveBeenCalledExactlyOnceWith(2);
  expect(pager.onPageChange).not.toHaveBeenCalled();
  expect(pager.gesture.enabled.get()).toBe(true);
});

it('keeps an interrupted swipe cancelable without reselecting the accepted page', () => {
  const pager = setup({ interruptible: true });
  pager.turnTo(1);
  expect(pager.gesture.enabled.get()).toBe(true);
  pager.gesture.onActivate();
  pager.gesture.onUpdate({ translationX: -180 });
  pager.gesture.onDeactivate({ translationX: -180, velocityX: -500, canceled: true });
  flushRN();
  expect(pager.position.get()).toBe(1);
  expect(runtime.timing).toHaveBeenCalledTimes(2);
  expect(pager.onPageChange).toHaveBeenCalledExactlyOnceWith(1);
});

it('keeps RTL swipes and system reduced-motion timing without an extra lock', () => {
  runtime.reduce = true;
  const pager = setup({ direction: -1 });
  pager.gesture.onActivate();
  pager.gesture.onUpdate({ translationX: 100 });
  pager.gesture.onDeactivate({ translationX: 100, velocityX: 0, canceled: false });
  flushRN();
  expect(runtime.timing).toHaveBeenCalledWith(1, expect.objectContaining({ reduceMotion: 'system' }), expect.any(Function));
  expect(runtime.setPage).toHaveBeenCalledExactlyOnceWith(1);
  expect(pager.gesture.enabled.get()).toBe(true);
});
