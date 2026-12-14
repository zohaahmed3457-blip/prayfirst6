export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function getNotificationPermissionState(): NotificationPermissionState {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  } catch {
    return 'unsupported';
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      typeof Notification.requestPermission !== 'function'
    ) {
      return 'unsupported';
    }
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return 'unsupported';
  }
}

export function sendCalmLocalNotification(title: string, body: string): boolean {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return false;
    }
    if (Notification.permission !== 'granted') {
      return false;
    }
    new Notification(title, { body });
    return true;
  } catch {
    return false;
  }
}

export interface NotificationCopyTemplates {
  approaching: (prayerName: string, minutes: number) => string;
  beginning: (prayerName: string) => string;
  lockActive: () => string;
  lockEnding: (prayerName: string) => string;
}

export const CALM_NOTIFICATION_COPY: NotificationCopyTemplates = {
  approaching: (prayerName, minutes) => `${prayerName} begins in ${minutes} minutes.`,
  beginning: (prayerName) => `${prayerName} time has begun.`,
  lockActive: () => 'Your Salah Lock is active.',
  lockEnding: (prayerName) => `${prayerName} protection window is ending soon.`,
};
