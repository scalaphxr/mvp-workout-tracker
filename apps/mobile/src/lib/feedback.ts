import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { toLocalDate } from './format';
import type { ReminderKind } from './reminder-plan';
import { REMINDER_NOTIFICATION_KIND, weightReminderDate } from './weight-check-in';

// A browser has neither a vibration motor worth the name nor local notifications.
const native = Platform.OS !== 'web';

/**
 * A short vibration: `tap` on every +/−, `done` on a logged set, `alarm` when rest is over,
 * `record` – a strong double one for a personal record.
 */
export function haptic(kind: 'tap' | 'done' | 'alarm' | 'record'): void {
  if (!native) return;
  if (kind === 'record') {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
      .then(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
      .catch(() => {});
    return;
  }
  const done =
    kind === 'tap'
      ? Haptics.selectionAsync()
      : Haptics.notificationAsync(
          kind === 'done'
            ? Haptics.NotificationFeedbackType.Success
            : Haptics.NotificationFeedbackType.Warning,
        );
  // A phone without a vibration motor is not an error.
  done.catch(() => {});
}

let player: AudioPlayer | null = null;

/**
 * The beep of the interval timer while the app is on the screen; with the screen locked the
 * notifications sound instead. It mixes with the user's music rather than stopping it.
 */
export function beep(): void {
  try {
    if (!player) {
      void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch(
        () => {},
      );
      player = createAudioPlayer(require('@/assets/sounds/beep.wav'));
    }
    void player.seekTo(0).catch(() => {});
    player.play();
  } catch {
    // No sound is no reason to stop the timer.
  }
}

/** Android channels: each kind of alert can be muted on its own in the system settings. */
type AlertChannel = 'rest' | 'interval' | 'interval-sound' | 'interval-vibration' | 'reminders';

let permitted: Promise<boolean> | null = null;
let permissionRequest: Promise<boolean> | null = null;
let foregroundHandlerReady = false;
const channels = new Map<AlertChannel, Promise<unknown>>();

/** Notifications are allowed already: reminders planned in the background never ask. */
async function allowed(): Promise<boolean> {
  if (!native) return false;
  return (await Notifications.getPermissionsAsync().catch(() => null))?.granted ?? false;
}

function prepareChannel(channel: AlertChannel, channelName: string) {
  // In the foreground the timer or the check-in card does the job instead of a banner.
  if (!foregroundHandlerReady) {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: false,
        shouldShowList: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
    foregroundHandlerReady = true;
  }
  if (Platform.OS === 'android' && !channels.has(channel)) {
    channels.set(
      channel,
      Notifications.setNotificationChannelAsync(channel, {
        name: channelName,
        importance: AndroidImportance.HIGH,
        sound: channel === 'interval-vibration' ? null : 'default',
        enableVibrate: channel !== 'interval-sound',
        ...(channel !== 'interval-sound' && { vibrationPattern: [0, 400, 200, 400] }),
      }).catch(() => {}),
    );
  }
  return channels.get(channel);
}

function askPermission(): Promise<boolean> {
  permissionRequest ??= (async () => {
    const current = await Notifications.getPermissionsAsync();
    return current.granted || (await Notifications.requestPermissionsAsync()).granted;
  })().catch(() => false).finally(() => { permissionRequest = null; });
  return permissionRequest;
}

async function prepare(channel: AlertChannel, channelName: string): Promise<boolean> {
  await prepareChannel(channel, channelName);
  return permitted ??= askPermission();
}

export interface AlertText {
  title: string;
  body: string;
  /** The name of the Android channel, as the system settings show it. */
  channel: string;
}

/**
 * Schedules a notification with sound and vibration at `date`, so it arrives with the screen
 * locked too. Returns what `cancelAlert` needs, or `null` if notifications are not allowed.
 */
async function scheduleAlert(
  channel: AlertChannel,
  date: Date,
  text: AlertText,
): Promise<string | null> {
  if (!native || date.getTime() <= Date.now() || !(await prepare(channel, text.channel))) {
    return null;
  }
  try {
    return await Notifications.scheduleNotificationAsync({
      content: { title: text.title, body: text.body, sound: channel !== 'interval-vibration' },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: channel },
    });
  } catch {
    return null;
  }
}

/** The "rest is over" notification. */
export function scheduleRestEnd(seconds: number, text: AlertText): Promise<string | null> {
  return scheduleAlert('rest', new Date(Date.now() + seconds * 1000), text);
}

/**
 * iOS keeps at most 64 pending notifications of an app; the rest are scheduled later. Room is
 * left for the reminders of the coming week (at most 17).
 */
export const MAX_SCHEDULED_ALERTS = 40;

/** A notification for every change of phase of the interval timer. */
export async function scheduleIntervalAlerts(
  alerts: readonly ({ at: number } & Omit<AlertText, 'channel'>)[],
  channelName: string,
  { sound, vibration }: { sound: boolean; vibration: boolean },
): Promise<string[]> {
  if (!sound && !vibration) return [];
  const channel = sound && vibration ? 'interval' : sound ? 'interval-sound' : 'interval-vibration';
  const ids = await Promise.all(
    alerts
      .slice(0, MAX_SCHEDULED_ALERTS)
      .map(({ at, ...text }) =>
        scheduleAlert(channel, new Date(at), { ...text, channel: channelName }),
      ),
  );
  return ids.filter((id): id is string => id !== null);
}

/**
 * Puts the planned reminders on the phone in place of the ones there were. Never asks for
 * permission: that happens when the user turns a reminder on (`allowReminders`).
 */
export async function replaceReminders(
  reminders: readonly ({ at: Date; kind: ReminderKind } & Omit<AlertText, 'channel'>)[],
  channelName: string,
  settledWeightDay?: Date,
): Promise<void> {
  if (!(await allowed())) return;
  if (settledWeightDay) {
    const presented = await Notifications.getPresentedNotificationsAsync().catch(() => []);
    await Promise.all(presented
      .filter(({ request }) => weightReminderDate(request.content.data, settledWeightDay) !== null)
      .map(({ request }) => Notifications.dismissNotificationAsync(request.identifier).catch(() => {})));
  }
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(
    scheduled
      .filter((request) => request.content.data?.kind === REMINDER_NOTIFICATION_KIND)
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier).catch(() => {})),
  );
  await prepareChannel('reminders', channelName);
  for (const { at, kind, title, body } of reminders) {
    if (at.getTime() <= Date.now()) continue;
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: true, data: { kind: REMINDER_NOTIFICATION_KIND, reminder: kind, date: toLocalDate(at) } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'reminders' },
    }).catch(() => null);
  }
}

/** Asks for permission to notify, when the user turns a reminder on. */
export async function allowReminders(channelName: string): Promise<boolean> {
  if (!native) return false;
  await prepareChannel('reminders', channelName);
  // An explicit switch can retry after changing permissions in system settings.
  const granted = await askPermission();
  if (granted) permitted = Promise.resolve(true);
  return granted;
}

export function cancelAlert(id: string | null): void {
  if (id) Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
}
