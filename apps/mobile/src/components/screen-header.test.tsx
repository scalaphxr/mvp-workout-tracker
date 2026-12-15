import { afterEach, describe, expect, it, vi } from 'vitest';

import { Layout } from '../constants/theme';
import { motionTokens } from '../lib/motion';
import { ScreenHeader } from './screen-header';

const system = vi.hoisted(() => ({
  startup: false,
  state: undefined as boolean | undefined,
  cleanup: undefined as (() => void) | undefined,
  notify: undefined as ((value: boolean) => void) | undefined,
  read: vi.fn<() => Promise<boolean>>(),
  remove: vi.fn(),
  styles: [] as { minHeight?: number; transform?: { scale: number }[] }[],
}));

vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useEffect: (effect: () => () => void) => { system.cleanup ??= effect(); },
  useState: (initial: boolean) => [system.state ?? initial, (value: boolean) => { system.state = value; }],
}));
vi.mock('react-native', () => ({
  AccessibilityInfo: {
    addEventListener: (_event: 'reduceMotionChanged', cb: (value: boolean) => void) => {
      system.notify = cb;
      return { remove: system.remove };
    },
    isReduceMotionEnabled: system.read,
  },
  I18nManager: { isRTL: false }, Pressable: 'Pressable', View: 'View',
  Platform: { OS: 'ios', select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default },
  StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 390, fontScale: 1 }),
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: 'AnimatedView' },
  Easing: { bezier: vi.fn() }, ReduceMotion: { System: 'system' },
  useAnimatedStyle: (compute: () => (typeof system.styles)[number]) => system.styles.push(compute()),
  useDerivedValue: (compute: () => number) => ({ get: compute }),
  useReducedMotion: () => system.startup,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0 }) }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/app-icon', () => ({ AppIcon: 'Icon' }));
vi.mock('@/constants/theme', async () => import('../constants/theme'));
vi.mock('@/lib/motion', async () => import('../lib/motion'));
vi.mock('@/hooks/use-theme', async () => {
  const { Colors } = await import('../constants/theme');
  return { useTheme: () => Colors.light };
});
vi.mock('./scroll-motion', () => ({ useScrollPosition: () => ({ get: () => 128 }) }));

function renderScrollStyles() {
  system.styles.length = 0;
  ScreenHeader({ title: 'История' });
  return [...system.styles];
}

afterEach(() => {
  system.cleanup?.();
  system.cleanup = undefined;
  system.notify = undefined;
  system.state = undefined;
  system.startup = false;
  vi.clearAllMocks();
});

describe('screen header motion preference', () => {
  const expanded = [{ minHeight: Layout.headerHeight }, { transform: [{ scale: 1 }] }];
  const collapsed = [{ minHeight: Layout.touchTarget }, { transform: [{ scale: motionTokens.headerScale }] }];

  it('updates scroll motion on a preference change and ignores a stale initial read', async () => {
    let resolve!: (value: boolean) => void;
    system.read.mockReturnValue(new Promise<boolean>((done) => { resolve = done; }));
    expect(renderScrollStyles()).toEqual(collapsed);
    system.notify?.(true);
    resolve(false);
    await Promise.resolve();
    expect(renderScrollStyles()).toEqual(expanded);
    system.notify?.(false);
    expect(renderScrollStyles()).toEqual(collapsed);
    system.cleanup?.();
    system.cleanup = undefined;
    expect(system.remove).toHaveBeenCalledOnce();
  });

  it('starts expanded without waiting for the asynchronous system read', () => {
    system.startup = true;
    system.read.mockResolvedValue(true);
    expect(renderScrollStyles()).toEqual(expanded);
  });
});
