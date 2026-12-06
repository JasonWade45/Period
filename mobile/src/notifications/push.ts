/**
 * إشعارات الدفع (Push Notifications) — بوابة أمان: لا تفاصيل صحية على شاشة القفل.
 * يُستخدم expo-notifications. الإشعارات محايدة («تذكير») ولا تحمل بيانات دورة.
 */
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

export async function requestPushPermission(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  const settings = await Notifications.getPermissionsAsync();
  if (settings.granted) return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.granted;
}

export async function registerPushToken(): Promise<string | null> {
  const ok = await requestPushPermission();
  if (!ok) return null;
  try {
    const token = await Notifications.getExpoPushTokenAsync();
    return token.data;
  } catch {
    return null;
  }
}

// بوابة الأمان: إشعار محايد (لا تفاصيل صحية)
export async function scheduleNeutralReminder(title: string, body: string, seconds: number): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body, // يجب أن يكون عامًا: «تذكير: سجّلي حالتكِ اليوم»
      sound: false,
    },
    trigger: { seconds, repeats: false },
  });
}

export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}
