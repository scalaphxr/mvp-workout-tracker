import { type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { foodCopy } from '../lib/food-copy';
import { CatalogAction, CatalogActions, CatalogResult, PortionFacts } from './food-catalog-ui';

vi.mock('react-native', () => ({ View: 'div', ActivityIndicator: 'progress', StyleSheet: { create: (input: unknown) => input },
  Platform: { OS: 'web', select: (values: { web?: unknown }) => values.web } }));
vi.mock('@/constants/theme', async () => import('../constants/theme'));
vi.mock('@/lib/food-copy', async () => import('../lib/food-copy'));
vi.mock('@/hooks/use-theme', () => ({ useTheme: () => ({}) }));
vi.mock('./app-icon', () => ({ AppIcon: () => null }));
vi.mock('./ui', () => ({ TextField: () => null }));
vi.mock('./themed-text', () => ({ ThemedText: ({ children }: { children: ReactNode }) => <span>{children}</span> }));
vi.mock('./motion', () => ({
  AnimatedNumber: ({ value }: { value: string }) => <strong>{value}</strong>,
  MotionPressable: ({ children, accessibilityLabel, disabled, accessibilityState }: {
    children: ReactNode; accessibilityLabel: string; disabled?: boolean; accessibilityState?: { expanded?: boolean; busy?: boolean };
  }) => <button aria-label={accessibilityLabel} disabled={disabled} aria-expanded={accessibilityState?.expanded}
    aria-busy={accessibilityState?.busy}>{children}</button>,
}));

const { renderToStaticMarkup } = await vi.importActual<{ renderToStaticMarkup(node: ReactNode): string }>('react-dom/server');

describe('food search and portion summary', () => {
  it.each([false, true])('exposes the methods disclosure state (%s) without a next page', (expanded) => {
    const html = renderToStaticMarkup(<CatalogActions labels={foodCopy('ru')} loading={false}>
      <CatalogAction title="Другой способ" expanded={expanded} onPress={vi.fn()} />
    </CatalogActions>);
    expect(html).toContain(`aria-expanded="${expanded}"`);
    expect(html).toContain('Другой способ');
    expect(html).not.toContain('Ещё продукты');
  });

  it('keeps offline actions available while preventing duplicate page requests', () => {
    const html = renderToStaticMarkup(<CatalogActions labels={foodCopy('ru')} loading onMore={vi.fn()}>
      <CatalogAction title="Ввести вручную" onPress={vi.fn()} />
      <CatalogAction title="К приёму пищи" onPress={vi.fn()} />
    </CatalogActions>);
    expect(html).toContain('>Ввести вручную<');
    expect(html).toContain('>К приёму пищи<');
    expect(html).toMatch(/aria-label="Ещё продукты"[^>]*disabled[^>]*aria-busy="true"/);
    expect(html.match(/disabled/g)).toHaveLength(1);
  });

  it('shows a localized next-page action when a cursor is available', () => {
    const html = renderToStaticMarkup(<CatalogActions labels={foodCopy('en')} loading={false} onMore={vi.fn()}>
      <CatalogAction title="Other methods" onPress={vi.fn()} />
    </CatalogActions>);
    expect(html).toContain('>More products<');
    expect(html).not.toContain('disabled');
  });

  it('distinguishes package size, nutrition basis, unknown values and printed zeroes', () => {
    const html = renderToStaticMarkup(<CatalogResult locale="ru" labels={foodCopy('ru')} brand="Марка" name="Напиток"
      basis="100 мл" subtitle="500 мл" amounts={{ kcal: 0, fat: 0, carbs: 1.5 }} onPress={() => {}} />);
    expect(html).toContain('Марка, Напиток, 500 мл, 100 мл, 0 ккал, Белки: Нет данных, Жиры: 0 г, Углеводы: 1,5 г');
    expect(html).toContain('>Б —<');
    expect(html).toContain('>Ж 0<');
  });

  it('renders the selected serving, including a known zero, without fabricating missing grams', () => {
    const html = renderToStaticMarkup(<PortionFacts locale="en" labels={foodCopy('en')} basis="70 g"
      amounts={{ kcal: 46.9, fat: 0, protein: 5.6 }} />);
    expect(html).toContain('>70 g<');
    expect(html).toContain('>46.9<');
    expect(html).toContain('>0 g<');
    expect(html).toContain('>5.6 g<');
    expect(html).toContain('>—<');
  });
});
