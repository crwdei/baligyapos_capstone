import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { DB } from "../infra/db";
import { todayKeyLocal } from "../infra/dateGuard";
import type { ProductRow } from "../infra/productRepo";

// Notification identifiers
const NOTIFICATION_IDS = {
  MORNING_GREETING: "morning-greeting",
  CLOSE_DAY_REMINDER: "close-day-reminder",
  STOCK_CHECK: "stock-check",
};

const REMINDER_NOTIFICATION_IDS = [
  NOTIFICATION_IDS.MORNING_GREETING,
  NOTIFICATION_IDS.CLOSE_DAY_REMINDER,
  "stock-check-breakfast",
  "stock-check-lunch",
  "stock-check-dinner",
];

// Configure notification behavior
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification.request.content.data;
    if (data?.type === "stock_check_trigger" || data?.type === "auto_backup_trigger") {
      return {
        shouldShowAlert: false,
        shouldShowBanner: false,
        shouldShowList: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
      } as any;
    }
    return {
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound:
        (notification.request.content.sound as unknown) !== false &&
        notification.request.content.sound !== null,
      shouldSetBadge: true,
    } as any;
  },
});

// Request permissions
export async function requestNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "default",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#FF231F7C",
    });
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  return finalStatus === "granted";
}

// Schedule daily reminder to close the day
export async function scheduleDailyCloseReminder() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const existing = scheduled.find(n => n.identifier === NOTIFICATION_IDS.CLOSE_DAY_REMINDER);
  
  if (existing) {
    await Notifications.cancelScheduledNotificationAsync(NOTIFICATION_IDS.CLOSE_DAY_REMINDER);
  }

  await Notifications.scheduleNotificationAsync({
    identifier: NOTIFICATION_IDS.CLOSE_DAY_REMINDER,
    content: {
      title: "Time to Close the Day",
      body: "Don't forget to close the day and count your cash!",
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: 20, // 8 PM
      minute: 0,
    },
  });
}

// Check low stock and send notification
export async function checkLowStockAndNotify(db: DB) {
  // Throttle: check if notification was sent less than 1 hour ago
  const lastNotifyRow = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key=?",
    ["last_low_stock_notify"]
  );
  const lastNotifyTime = lastNotifyRow?.value ? parseInt(lastNotifyRow.value, 10) : 0;
  const now = Date.now();
  const oneHourMs = 60 * 60 * 1000;
  
  if (now - lastNotifyTime < oneHourMs) {
    return; // Skip if notified within the last hour
  }

  const products = await db.getAllAsync<ProductRow>(
    `SELECT * FROM products 
     WHERE is_active=1 
     AND track_stock=1 
     AND current_stock <= reorder_level 
     AND current_stock > 0
     ORDER BY current_stock ASC`
  );

  if (products.length === 0) return;

  const productNames = products.slice(0, 3).map((p) => p.name).join(", ");
  const moreText = products.length > 3 ? ` and ${products.length - 3} more` : "";

  await Notifications.scheduleNotificationAsync({
    content: {
      title: `${products.length} Product${products.length > 1 ? "s" : ""} Low on Stock`,
      body: `${productNames}${moreText}`,
      sound: true,
      data: { type: "low_stock", count: products.length },
    },
    trigger: null, // Send immediately
  });

  // Save timestamp after sending
  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["last_low_stock_notify", String(now)]
  );
}

// Check out of stock and send notification
export async function checkOutOfStockAndNotify(db: DB) {
  // Throttle: check if notification was sent less than 1 hour ago
  const lastNotifyRow = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key=?",
    ["last_out_of_stock_notify"]
  );
  const lastNotifyTime = lastNotifyRow?.value ? parseInt(lastNotifyRow.value, 10) : 0;
  const now = Date.now();
  const oneHourMs = 60 * 60 * 1000;
  
  if (now - lastNotifyTime < oneHourMs) {
    return; // Skip if notified within the last hour
  }

  const products = await db.getAllAsync<ProductRow>(
    `SELECT * FROM products 
     WHERE is_active=1 
     AND track_stock=1 
     AND current_stock <= 0
     ORDER BY name ASC`
  );

  if (products.length === 0) return;

  const productNames = products.slice(0, 3).map((p) => p.name).join(", ");
  const moreText = products.length > 3 ? ` and ${products.length - 3} more` : "";

  await Notifications.scheduleNotificationAsync({
    content: {
      title: `${products.length} Product${products.length > 1 ? "s" : ""} Out of Stock`,
      body: `${productNames}${moreText}`,
      sound: true,
      data: { type: "out_of_stock", count: products.length },
    },
    trigger: null,
  });

  // Save timestamp after sending
  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["last_out_of_stock_notify", String(now)]
  );
}

// Send daily sales summary
export async function sendDailySalesSummary(db: DB) {
  const today = todayKeyLocal();
  
  const result = await db.getFirstAsync<{ total: number; count: number }>(
    `SELECT 
      COALESCE(SUM(total_cents), 0) as total,
      COUNT(*) as count
     FROM transactions 
     WHERE sale_date = ? AND status = 'COMPLETED'`,
    [today]
  );

  if (!result || result.count === 0) return;

  const totalPesos = (result.total / 100).toFixed(2);

  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Today's Sales Summary",
      body: `${result.count} transaction${result.count > 1 ? "s" : ""} • ₱${totalPesos}`,
      sound: true,
      data: { type: "daily_summary", total: result.total, count: result.count },
    },
    trigger: null,
  });
}

// Schedule morning greeting
export async function scheduleMorningGreeting() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const existing = scheduled.find(n => n.identifier === NOTIFICATION_IDS.MORNING_GREETING);
  
  if (existing) {
    await Notifications.cancelScheduledNotificationAsync(NOTIFICATION_IDS.MORNING_GREETING);
  }

  await Notifications.scheduleNotificationAsync({
    identifier: NOTIFICATION_IDS.MORNING_GREETING,
    content: {
      title: "Good Morning!",
      body: "Ready to start a great day of sales?",
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: 7, // 7 AM
      minute: 0,
    },
  });
}

// Schedule stock check notifications at eating times (3x daily)
export async function scheduleStockCheckNotifications() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const existingIds = ["stock-check-breakfast", "stock-check-lunch", "stock-check-dinner"];
  
  for (const id of existingIds) {
    const existing = scheduled.find(n => n.identifier === id);
    if (existing) {
      await Notifications.cancelScheduledNotificationAsync(id);
    }
  }

  const times = [
    { id: "stock-check-breakfast", hour: 7, label: "Breakfast" },
    { id: "stock-check-lunch", hour: 12, label: "Lunch" },
    { id: "stock-check-dinner", hour: 18, label: "Dinner" },
  ];

  for (const { id, hour, label } of times) {
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: {
        title: "",
        body: "",
        sound: false,
        data: { type: "stock_check_trigger", time: label.toLowerCase() },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute: 0,
      },
    });
  }
}

// Cancel stock check notifications
export async function cancelStockCheckNotifications() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const existingIds = ["stock-check-breakfast", "stock-check-lunch", "stock-check-dinner"];
  
  for (const id of existingIds) {
    const existing = scheduled.find(n => n.identifier === id);
    if (existing) {
      await Notifications.cancelScheduledNotificationAsync(id);
    }
  }
}

// Cancel only reminder/stock-check notifications, preserving scheduled auto-backup jobs
export async function cancelReminderNotifications() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const scheduledIds = new Set(scheduled.map((n) => n.identifier));
  for (const id of REMINDER_NOTIFICATION_IDS) {
    if (scheduledIds.has(id)) {
      await Notifications.cancelScheduledNotificationAsync(id);
    }
  }
}

export async function getNotificationsEnabled(db: DB): Promise<boolean> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='notifications_enabled'"
    );
    return row ? row.value !== "0" : true;
  } catch {
    return true;
  }
}

export async function setNotificationsEnabled(db: DB, enabled: boolean): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES('notifications_enabled', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    [enabled ? "1" : "0"]
  );
}

// Cancel all notifications
export async function cancelAllNotifications() {
  await Notifications.cancelAllScheduledNotificationsAsync();
}

// Check if daily reminders are already scheduled
export async function areRemindersScheduled(): Promise<boolean> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const hasCloseReminder = scheduled.some(
    (n) => n.identifier === NOTIFICATION_IDS.CLOSE_DAY_REMINDER
  );
  const hasMorningGreeting = scheduled.some(
    (n) => n.identifier === NOTIFICATION_IDS.MORNING_GREETING
  );
  const hasBreakfast = scheduled.some((n) => n.identifier === "stock-check-breakfast");
  const hasLunch = scheduled.some((n) => n.identifier === "stock-check-lunch");
  const hasDinner = scheduled.some((n) => n.identifier === "stock-check-dinner");
  return hasCloseReminder && hasMorningGreeting && hasBreakfast && hasLunch && hasDinner;
}

// Check if stock check notifications are scheduled
export async function areStockChecksScheduled(): Promise<boolean> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  return scheduled.some(
    (n) => n.identifier === "stock-check-breakfast" || 
           n.identifier === "stock-check-lunch" || 
           n.identifier === "stock-check-dinner"
  );
}

// Get scheduled notifications count
export async function getScheduledNotificationsCount(): Promise<number> {
  const notifications = await Notifications.getAllScheduledNotificationsAsync();
  return notifications.length;
}
