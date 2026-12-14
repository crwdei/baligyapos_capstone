import * as FileSystem from "expo-file-system/legacy";
import { DB } from "../infra/db";
import { assertCanSync, CloudAuthError, isRetryableAuthError, withRetry } from "./cloudSyncService";
import { createBackup } from "./backupService";
import { getSupabaseClient } from "./supabaseClient";

export async function uploadBackupToCloud(db: DB) {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Cloud not configured.");

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError && isRetryableAuthError(sessionError)) {
    throw new Error("Offline or network unstable. Please check your internet connection and try again.");
  }
  if (sessionError || !session) {
    throw new CloudAuthError("You must be logged in to the cloud to backup.");
  }

  const storeIdRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='store_id'");
  const storeId = storeIdRow?.value;
  if (!storeId) {
    throw new Error("Store ID not found. Please log in again.");
  }

  // Owner-only enforcement — friendly error instead of raw RLS failures
  await assertCanSync(supabase, session.user.id, storeId);

  // Lightweight network ping to fail fast on slow internet before generating backup (adaptive 8s timeout)
  try {
    const pingPromise = supabase.from('stores').select('id').limit(1);
    const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Network timeout')), 8000));
    const { error: pingError } = await Promise.race([pingPromise, timeoutPromise]) as any;
    if (pingError) throw pingError; 
  } catch (err: any) {
    throw new Error(`Network timeout: Unable to reach the cloud server. Skipping backup. (${err.message})`);
  }

  // Create a local backup first
  const localBackupUri = await createBackup(db);
  const fileName = localBackupUri.split('/').pop() || `backup_${Date.now()}.db`;
  const cloudPath = `${storeId}/${fileName}`;

  try {
    const formData = new FormData();
    formData.append("file", {
      uri: localBackupUri,
      name: fileName,
      type: "application/octet-stream",
    } as any);

    await withRetry(async () => {
      const { error: uploadError } = await supabase.storage
        .from("pos_backups")
        .upload(cloudPath, formData, {
          upsert: true,
        });

      if (uploadError) throw new Error(`Upload failed: ${uploadError.message}`);
    }, { label: 'Cloud backup upload' });

    // Rolling Backup Cleanup: Keep only the 7 most recent backups
    const { data: existingBackups, error: listError } = await supabase.storage
      .from("pos_backups")
      .list(storeId, {
        sortBy: { column: 'created_at', order: 'desc' }
      });

    if (!listError && existingBackups && existingBackups.length > 7) {
      // Get files older than the 7th
      const filesToDelete = existingBackups.slice(7).map(file => `${storeId}/${file.name}`);
      if (filesToDelete.length > 0) {
        await supabase.storage.from("pos_backups").remove(filesToDelete);
        console.log(`[cloudBackup] Cleaned up ${filesToDelete.length} old backups`);
      }
    }

    return cloudPath;
  } catch (e: any) {
    throw new Error(`Failed to upload backup: ${e.message}`);
  }
}

export async function listCloudBackups(db: DB) {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Cloud not configured.");

  const storeIdRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='store_id'");
  const storeId = storeIdRow?.value;
  if (!storeId) return [];

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError && isRetryableAuthError(sessionError)) {
    throw new Error("Offline or network unstable. Please check your internet connection and try again.");
  }
  if (sessionError || !session) {
    throw new CloudAuthError("Your cloud session has expired. Please sign out and log back in from the Settings page.");
  }

  const { data, error } = await supabase.storage.from("pos_backups").list(storeId, {
    sortBy: { column: 'created_at', order: 'desc' }
  });
  if (error) throw new Error(`Failed to list backups: ${error.message}`);

  return data || [];
}

export async function downloadCloudBackup(cloudPath: string) {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Cloud not configured.");

  // Generate a signed URL for 60 seconds
  const { data, error } = await supabase.storage
    .from("pos_backups")
    .createSignedUrl(cloudPath, 60);

  if (error || !data?.signedUrl) {
    throw new Error(`Failed to get download URL: ${error?.message}`);
  }

  const fileName = cloudPath.split('/').pop() || `cloud_backup_${Date.now()}.db`;
  const dir = (FileSystem as any).cacheDirectory || (FileSystem as any).documentDirectory;
  const localUri = `${dir}cloud_restore_${Date.now()}_${fileName}`;

  // Download directly to a unique temp path and verify HTTP 2xx before returning
  let result: FileSystem.FileSystemDownloadResult;
  try {
    result = await FileSystem.downloadAsync(data.signedUrl, localUri);
  } catch (err: any) {
    await FileSystem.deleteAsync(localUri, { idempotent: true }).catch(() => {});
    throw err;
  }
  if (typeof result.status !== 'number' || result.status < 200 || result.status >= 300) {
    await FileSystem.deleteAsync(result.uri || localUri, { idempotent: true }).catch(() => {});
    throw new Error(`Cloud backup download failed (HTTP ${result.status ?? 'unknown'})`);
  }
  return result.uri;
}
