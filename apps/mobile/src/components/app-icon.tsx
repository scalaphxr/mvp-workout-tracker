import { type SvgProps, SvgXml } from 'react-native-svg';

import { appIconGlyph, type AppIconName, lucideAtlas } from './app-icon-atlas';

export type { AppIconName } from './app-icon-atlas';

type AppIconProps = Pick<SvgProps, 'style' | 'aria-hidden' | 'accessibilityLabel'> & {
  name: AppIconName;
  color?: SvgProps['color'];
  size?: number;
  strokeWidth?: number;
};

/** Decorative by default; label the enclosing button rather than duplicating its label. */
export function AppIcon({ name, color = '#000', size = 24, style, strokeWidth = 2,
  accessibilityLabel, 'aria-hidden': hidden = !accessibilityLabel }: AppIconProps) {
  return (
    <SvgXml xml={lucideAtlas[appIconGlyph(name)]} override={{
      width: size, height: size, color, style, strokeWidth,
      ...(name === 'heart' && { fill: color }),
      'aria-hidden': hidden, accessible: !hidden,
      accessibilityLabel: hidden ? undefined : accessibilityLabel,
      accessibilityRole: hidden ? undefined : 'image',
    }} />
  );
}
