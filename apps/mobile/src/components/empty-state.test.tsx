import { type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Colors, Typography } from '../constants/theme';
import { EmptyState, EmptyStateMessage } from './empty-state';
import { ThemedText, type ThemedTextProps } from './themed-text';
import { ThemedView } from './themed-view';

vi.mock('react-native', () => ({
  Image: 'Image', Text: 'Text', View: 'View',
  Platform: { OS: 'ios', select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default },
  StyleSheet: {
    create: (styles: unknown) => styles,
    flatten: (style: unknown) => Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity)) : style,
  },
}));
vi.mock('@/constants/theme', async () => import('../constants/theme'));
vi.mock('@/hooks/use-theme', () => ({ useTheme: () => palette }));
vi.mock('./entrance', () => ({ EntranceView: 'EntranceView' }));

let palette: typeof Colors.light | typeof Colors.dark = Colors.light;

describe('shared empty-state presentation', () => {
  it.each(['light', 'dark'] as const)('uses the %s palette and semantic heading', (scheme) => {
    palette = Colors[scheme];
    const heading = EmptyStateMessage({ title: 'Нет записей', text: 'Добавьте первую запись' });
    const [title, body] = heading.props.children as ReactElement<ThemedTextProps>[];
    expect(title.type).toBe(ThemedText);
    expect(title.props).toMatchObject({ accessibilityRole: 'header', style: Typography.subheading });
    expect(ThemedText(title.props).props.style[0]).toEqual({ color: palette.text });
    expect(ThemedText(body.props).props.style[0]).toEqual({ color: palette.textSecondary });

    const screen = EmptyState({ title: 'Нет записей', text: 'Добавьте первую запись', picture: 1 });
    expect(screen.type).toBe(ThemedView);
    expect(screen.props.children[0].props.accessible).toBe(false);
    expect(screen.props.children[1].type).toBe(EmptyStateMessage);
    expect(ThemedView(screen.props).props.style[0]).toEqual({ backgroundColor: palette.background });
  });

  it('does not expose an empty heading for an inline note without a title', () => {
    const note = EmptyStateMessage({ text: 'Добавьте первую запись' });
    expect(note.props.children[0]).toBeNull();
    expect(note.props.children[1].props.children).toBe('Добавьте первую запись');
  });
});
