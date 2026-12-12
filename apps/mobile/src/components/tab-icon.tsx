import { GraffitiIcon, type GraffitiIconName } from './graffiti-icon';

export type TabIconName = Extract<GraffitiIconName, 'home' | 'food' | 'workout' | 'progress' | 'profile'>;

export function TabIcon({ name, color, size, focused }: {
  name: TabIconName;
  color: string;
  size: number;
  focused: boolean;
}) {
  return <GraffitiIcon name={name} color={color} size={size} emphasized={focused} />;
}
