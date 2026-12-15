import type { GestureResponderEvent, PressableProps } from 'react-native';
import { expect, it, vi } from 'vitest';

import { ToggleSwitch } from './toggle-switch';

vi.mock('react-native', () => ({
  Pressable: 'Pressable', View: 'View',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
}));
vi.mock('@/constants/theme', () => ({ Layout: {}, Radius: {}, Spacing: {} }));
vi.mock('@/hooks/use-theme', () => ({ useTheme: () => ({}) }));

it('gives static feedback on press without toggling before activation', () => {
  const onValueChange = vi.fn();
  const props: PressableProps = ToggleSwitch({ label: 'Напоминания', value: true, onValueChange }).props;
  expect(props).toMatchObject({
    accessibilityRole: 'switch', accessibilityLabel: 'Напоминания', accessibilityState: { checked: true },
  });
  expect(props.onPressIn).toBeUndefined();
  const { style } = props;
  if (typeof style !== 'function') throw new Error('Expected pressed-state styling');
  const webState = { hovered: false, pressed: true };
  const releasedState = { ...webState, pressed: false };
  expect(style(webState)).toContainEqual({ opacity: 0.7 });
  expect(style(releasedState)).not.toContainEqual({ opacity: 0.7 });
  expect(onValueChange).not.toHaveBeenCalled();
  props.onPress?.({} as GestureResponderEvent);
  expect(onValueChange).toHaveBeenCalledExactlyOnceWith(false);
});
