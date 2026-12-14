/**
 * Legacy Model Cleanup Service
 *
 * Implements a narrowly scoped, safe migration routine to remove obsolete
 * Qwen GGUF model files and partial download sidecars from existing installations.
 *
 * SAFETY REQUIREMENTS:
 * - Operates ONLY within the application's document directory.
 * - Targets ONLY verified obsolete model artifacts (qwen2.5.gguf, qwen2.5.dlstate.json).
 * - NEVER touches SQLite databases (*.db, *.sqlite), transaction records, customer data,
 *   receipts, backups, settings, or encryption keys.
 * - Fully idempotent (checks existence before deletion, safe on repeated calls).
 * - Errors are caught and logged; failures NEVER block app startup.
 *
 * ACTIVATION GATE:
 * - LEGACY_MODEL_CLEANUP_ENABLED is set to FALSE during Phase 2.
 * - Must NOT be executed until a future authorized deployment phase explicitly enables it.
 */

import * as FileSystem from "expo-file-system/legacy";

/** Explicit feature flag gating execution. Must remain FALSE until authorized. */
export const LEGACY_MODEL_CLEANUP_ENABLED = false;

/** Exact filenames eligible for cleanup. Whitelist is strictly enforced. */
const LEGACY_MODEL_FILENAMES = Object.freeze([
  "qwen2.5.gguf",
  "qwen2.5.dlstate.json",
]);

export interface CleanupResult {
  executed: boolean;
  skippedReason?: string;
  filesExamined: string[];
  deletedFiles: string[];
  bytesFreed: number;
  errors: string[];
}

/**
 * Validates that a file path is strictly an approved legacy model file
 * inside the app's document directory.
 */
function isSafeLegacyModelPath(filePath: string): boolean {
  const docDir = (FileSystem as any).documentDirectory;
  if (!docDir || !filePath.startsWith(docDir)) {
    return false;
  }
  const fileName = filePath.slice(docDir.length);
  return LEGACY_MODEL_FILENAMES.includes(fileName);
}

/**
 * Cleans up legacy Qwen model files if enabled.
 * If disabled via LEGACY_MODEL_CLEANUP_ENABLED, returns immediately without side effects.
 */
export async function cleanupLegacyModelFiles(): Promise<CleanupResult> {
  const result: CleanupResult = {
    executed: false,
    filesExamined: [],
    deletedFiles: [],
    bytesFreed: 0,
    errors: [],
  };

  if (!LEGACY_MODEL_CLEANUP_ENABLED) {
    result.skippedReason = "Legacy model cleanup is disabled in Phase 2.";
    return result;
  }

  result.executed = true;
  const docDir = (FileSystem as any).documentDirectory;
  if (!docDir) {
    result.errors.push("FileSystem.documentDirectory is unavailable.");
    return result;
  }

  for (const fileName of LEGACY_MODEL_FILENAMES) {
    const targetPath = docDir + fileName;
    result.filesExamined.push(fileName);

    if (!isSafeLegacyModelPath(targetPath)) {
      result.errors.push(`Safety check failed for path: ${targetPath}`);
      continue;
    }

    try {
      const info = await FileSystem.getInfoAsync(targetPath);
      if (info.exists) {
        const size = (info as any).size ?? 0;
        await FileSystem.deleteAsync(targetPath, { idempotent: true });
        result.deletedFiles.push(fileName);
        result.bytesFreed += size;
      }
    } catch (e: any) {
      const errMsg = `Failed to delete ${fileName}: ${e?.message ?? String(e)}`;
      console.warn(`[LegacyModelCleanup] ${errMsg}`);
      result.errors.push(errMsg);
    }
  }

  return result;
}
