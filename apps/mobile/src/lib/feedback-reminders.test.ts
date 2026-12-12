import { beforeEach, describe, expect, it, vi } from 'vitest';

import { allowReminders, replaceReminders } from './feedback';

const expo = vi.hoisted(() => ({
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn().mockResolvedValue(null),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getPresentedNotificationsAsync: vi.fn(),
  dismissNotificationAsync: vi.fn().mockResolvedValue(undefined),
  getAllScheduledNotificationsAsync: vi.fn(),
  cancelScheduledNotificationAsync: vi.fn().mockResolvedValue(undefined),
  scheduleNotificationAsync: vi.fn().mockResolvedValue('new-id'),
}));
vi.mock('expo-notifications', () => expo);
vi.mock('expo-audio', () => ({}));
vi.mock('expo-haptics', () => ({}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

const today = new Date(2099, 0, 10, 8);
const tomorrow = new Date(2099, 0, 11, 8);
const request = (identifier: string, data: Record<string, string>) => ({ identifier, content: { data } });
const reminder = (reminder: string, date = '2099-01-10') => ({ kind: 'reminder', reminder, date });

beforeEach(() => {
  vi.clearAllMocks();
  expo.getPermissionsAsync.mockResolvedValue({ granted: true });
  expo.getAllScheduledNotificationsAsync.mockResolvedValue([]);
  expo.getPresentedNotificationsAsync.mockResolvedValue([]);
});

describe('device weigh-in reminders', () => {
  it('sets the local date and reminder type without requesting permission in the background', async () => {
    await replaceReminders([{ kind: 'weight', at: today, title: 'Weigh in', body: 'Log your weight' }], 'Reminders');
    expect(expo.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(expo.scheduleNotificationAsync).toHaveBeenCalledWith({
      content: { title: 'Weigh in', body: 'Log your weight', sound: true, data: reminder('weight') },
      trigger: { type: 'date', date: today, channelId: 'reminders' },
    });
  });

  it('clears only that day’s delivered weigh-in reminder and leaves timer alerts alone', async () => {
    expo.getPresentedNotificationsAsync.mockResolvedValue([
      { request: request('weight-today', reminder('weight')) },
      { request: request('yesterday', reminder('weight', '2099-01-09')) },
      { request: request('workout', reminder('workout')) },
    ]);
    expo.getAllScheduledNotificationsAsync.mockResolvedValue([
      request('old-reminder', reminder('weight', '2099-01-11')),
      request('rest-timer', {}),
    ]);
    await replaceReminders([{ kind: 'weight', at: tomorrow, title: 'Weigh in', body: 'Log your weight' }], 'Reminders', today);
    expect(expo.dismissNotificationAsync.mock.calls).toEqual([['weight-today']]);
    expect(expo.cancelScheduledNotificationAsync.mock.calls).toEqual([['old-reminder']]);
    expect(expo.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.objectContaining({ data: reminder('weight', '2099-01-11') }),
    }));
  });

  it('does not request access on a background refresh, but can retry an explicit opt-in', async () => {
    expo.getPermissionsAsync.mockResolvedValue({ granted: false });
    expo.requestPermissionsAsync.mockResolvedValueOnce({ granted: false }).mockResolvedValueOnce({ granted: true });
    await replaceReminders([], 'Reminders');
    expect(expo.requestPermissionsAsync).not.toHaveBeenCalled();
    await expect(allowReminders('Reminders')).resolves.toBe(false);
    await expect(allowReminders('Reminders')).resolves.toBe(true);
    expect(expo.requestPermissionsAsync).toHaveBeenCalledTimes(2);
  });
});
