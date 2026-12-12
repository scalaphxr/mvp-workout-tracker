import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { appIconAliases, appIconGlyph, type AppIconName, lucideAtlas, lucideSource } from './app-icon-atlas';

// Snapshot of names from HEAD and the working tree, including dynamic JSX choices,
// icon props on shared wrappers, and the archive/home-food migration targets.
const migrationNames = [
  'add', 'add-circle-outline', 'alarm-outline', 'archive', 'archive-outline', 'archive-restore',
  'arrow-back', 'arrow-down', 'arrow-forward', 'arrow-up', 'attach-outline',
  'barbell', 'barbell-outline', 'barcode-outline', 'body', 'body-outline', 'business-outline',
  'cafe-outline', 'calendar', 'calendar-outline', 'chatbox-ellipses-outline', 'chatbubble-ellipses-outline',
  'checkbox', 'checkmark', 'checkmark-circle', 'checkmark-circle-outline',
  'chevron-back', 'chevron-down', 'chevron-forward', 'chevron-up', 'clipboard-outline',
  'close', 'close-circle', 'close-circle-outline', 'cloud-done-outline', 'contrast-outline', 'create-outline',
  'document-text', 'document-text-outline', 'ellipse-outline', 'ellipsis-horizontal', 'ellipsis-vertical',
  'fitness-outline', 'flag-outline', 'flame', 'flame-outline', 'flash-outline', 'globe-outline',
  'heart', 'heart-outline', 'home-food', 'home-outline', 'hourglass-outline', 'information-circle-outline',
  'key-outline', 'language-outline', 'layers-outline', 'leaf-outline', 'library-outline', 'link',
  'list', 'list-outline', 'lock-closed-outline', 'log-in-outline', 'log-out-outline', 'mail-outline',
  'medal-outline', 'moon-outline', 'notifications-outline', 'nutrition-outline', 'options-outline',
  'partly-sunny-outline', 'person-circle-outline', 'phone-portrait-outline', 'play', 'play-circle-outline',
  'play-skip-back-outline', 'play-skip-forward-outline', 'pulse-outline', 'qr-code', 'refresh-outline',
  'remove', 'repeat', 'repeat-outline', 'resize-outline', 'restaurant-outline', 'ribbon-outline',
  'scale-outline', 'search', 'search-outline', 'settings-outline', 'share-social-outline',
  'shield-checkmark-outline', 'sparkles', 'sparkles-outline', 'speedometer-outline', 'square-outline',
  'stats-chart-outline', 'sunny-outline', 'swap-horizontal', 'sync-outline', 'time', 'time-outline',
  'timer-outline', 'trash-outline', 'trophy', 'trophy-outline', 'volume-high-outline', 'volume-mute-outline',
  'walk', 'walk-outline',
] as const satisfies readonly AppIconName[];

const asset = (file: string) => readFileSync(new URL(`../../assets/licenses/${file}`, import.meta.url), 'utf8');

describe('Lucide app icon atlas', () => {
  it('resolves every compatibility name and alias to an actual glyph without a fallback', () => {
    for (const name of [...migrationNames, ...Object.keys(appIconAliases) as (keyof typeof appIconAliases)[]]) {
      expect(Object.hasOwn(lucideAtlas, appIconGlyph(name)), name).toBe(true);
    }
    expect(appIconGlyph('checkbox')).not.toBe(appIconGlyph('square-outline'));
    expect(appIconGlyph('chevron-back')).not.toBe(appIconGlyph('chevron-forward'));
  });

  it('uses 24-unit Lucide SVGs with real geometry and themeable strokes', () => {
    for (const [glyph, xml] of Object.entries(lucideAtlas)) {
      expect(xml, glyph).toContain(`class="lucide lucide-${glyph}"`);
      expect(xml, glyph).toContain('viewBox="0 0 24 24"');
      expect(xml, glyph).toContain('stroke="currentColor"');
      expect(xml, glyph).toMatch(/<(path|circle|rect|line|polyline|polygon|ellipse)\s/);
    }
  });

  it('pins the upstream artifact and ships source attribution and the license', () => {
    expect(lucideSource).toMatchObject({ package: 'lucide-static', version: '0.468.0',
      repository: 'https://github.com/lucide-icons/lucide',
      tarball: 'https://registry.npmjs.org/lucide-static/-/lucide-static-0.468.0.tgz' });
    const attribution = asset('LUCIDE.md');
    for (const value of Object.values(lucideSource)) expect(attribution).toContain(value);
    expect(asset('LUCIDE-LICENSE.txt')).toMatch(/ISC License[\s\S]+Cole Bemis[\s\S]+Lucide Contributors/);
  });
});
