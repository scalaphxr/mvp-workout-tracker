import { AppIcon, type AppIconName } from './app-icon';

const glyphs = {
  steps: 'footprints',
  calories: 'flame-outline',
  activity: 'activity',
  food: 'utensils',
  home: 'house',
  programs: 'clipboard',
  workout: 'dumbbell',
  progress: 'chart-no-axes-column-increasing',
  profile: 'user-round',
  play: 'play',
  sleep: 'moon',
} as const satisfies Record<string, AppIconName>;

export type GraffitiIconName = keyof typeof glyphs;

export function GraffitiIcon({ name, color, size, emphasized = false }: {
  name: GraffitiIconName;
  color: string;
  size: number;
  emphasized?: boolean;
}) {
  return <AppIcon name={glyphs[name]} color={color} size={size} strokeWidth={emphasized ? 2.5 : 2} />;
}
