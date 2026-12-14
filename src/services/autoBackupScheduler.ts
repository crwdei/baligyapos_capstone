// src/services/autoBackupScheduler.ts
import * as Notifications from "expo-notifications";
import { getDb } from "../infra/db";
import { cleanupOldBackups, createAutoBackup, isAutoBackupEnabled } from "./autoBackupService";

const AUTO_BACKUP_NOTIFICATION_ID = "auto-backup-daily";

let schedulerLockTail: Promise<any> = Promise.resolve();
function runWithSchedulerLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = schedulerLockTail.then(fn, fn);
  schedulerLockTail = next.then(() => {}, () => {});
  return next;
}

// ── Schedule daily backup at 2 AM ─────────────────────────────
export async function scheduleAutoBackup(): Promise<void> {
  try {
    // Cancel existing schedule first
    await cancelAutoBackup();

    // Schedule daily notification at 2 AM
    await Notifications.scheduleNotificationAsync({
      identifier: AUTO_BACKUP_NOTIFICATION_ID,
      content: {
        title: "Auto Backup",
        body: "Creating automatic backup...",
        data: { type: "auto_backup_trigger" },
        sound: false, // Silent
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: 2,
        minute: 0,
      },
    });

    console.log("[autoBackupScheduler] Daily backup scheduled at 2:00 AM");
  } catch (e: any) {
    console.error("[autoBackupScheduler] scheduleAutoBackup failed:", e);
    throw e;
  }
}

// ── Cancel scheduled backup ───────────────────────────────────
export async function cancelAutoBackup(): Promise<void> {
  try {
    await Notifications.cancelScheduledNotificationAsync(AUTO_BACKUP_NOTIFICATION_ID);
    console.log("[autoBackupScheduler] Auto backup schedule cancelled");
  } catch (e: any) {
    console.warn("[autoBackupScheduler] cancelAutoBackup failed:", e);
  }
}

// ── Check if auto backup is scheduled ─────────────────────────
export async function isAutoBackupScheduled(): Promise<boolean> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    return scheduled.some((n) => n.identifier === AUTO_BACKUP_NOTIFICATION_ID);
  } catch {
    return false;
  }
}

// ── Handle backup trigger (called when notification fires) ────
export async function handleAutoBackupTrigger(): Promise<void> {
  return runWithSchedulerLock(async () => {
  try {
    console.log("[autoBackupScheduler] Auto backup triggered");

    const db = await getDb();
    const enabled = await isAutoBackupEnabled(db);

    if (!enabled) {
      console.log("[autoBackupScheduler] Auto backup is disabled, skipping");
      return;
    }

    // Create backup
    const backupUri = await createAutoBackup(db);
    console.log("[autoBackupScheduler] Auto backup created:", backupUri);

    // Cleanup old backups
    const deletedCount = await cleanupOldBackups();
    if (deletedCount > 0) {
      console.log("[autoBackupScheduler] Cleaned up", deletedCount, "old backups");
    }

    // Show silent success notification (optional)
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Backup Complete",
        body: "Your data has been backed up automatically.",
        sound: false,
      },
      trigger: null, // Show immediately
    });
  } catch (e: any) {
    console.error("[autoBackupScheduler] handleAutoBackupTrigger failed:", e);

    // Show error notification
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Backup Failed",
        body: "Automatic backup failed. Please create a manual backup.",
        sound: true,
      },
      trigger: null,
    });
  }
  });
}

// ── Fallback: Check and create backup if needed (on app open) ─
export async function checkAndCreateBackupIfNeeded(): Promise<boolean> {
  return runWithSchedulerLock(async () => {
  try {
    const db = await getDb();
    const enabled = await isAutoBackupEnabled(db);

    if (!enabled) {
      return false;
    }

    // Check if backup is needed (>24 hours since last)
    const lastBackup = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='last_auto_backup_date'"
    );

    if (!lastBackup?.value) {
      // Never backed up - create first backup
      console.log("[autoBackupScheduler] Creating first auto backup");
      await createAutoBackup(db);
      await cleanupOldBackups();
      return true;
    }

    const lastDate = new Date(lastBackup.value);
    const now = new Date();
    const hoursSince = (now.getTime() - lastDate.getTime()) / (1000 * 60 * 60);

    if (isNaN(hoursSince) || hoursSince >= 24) {
      // More than 24 hours - create backup
      console.log("[autoBackupScheduler] Creating overdue auto backup (", Math.floor(hoursSince), "hours since last)");
      await createAutoBackup(db);
      await cleanupOldBackups();
      return true;
    }

    return false;
  } catch (e: any) {
    console.error("[autoBackupScheduler] checkAndCreateBackupIfNeeded failed:", e);
    return false;
  }
  });
}
