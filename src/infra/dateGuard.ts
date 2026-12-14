import { DB } from "./db";

export function formatDateKeyLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayKeyLocal(): string {
  return formatDateKeyLocal(new Date());
}

export async function assertDateNotRolledBack(
  db: DB,
  refDate: Date = new Date()
): Promise<void> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key=?",
    ["last_app_open_date"]
  );
  const lastOpen = row?.value;
  const today = formatDateKeyLocal(refDate);
  if (lastOpen && today < lastOpen) {
    throw new Error(
      `Cannot complete action: your phone's date appears incorrect ` +
      `(last recorded: ${lastOpen}, current: ${today}). ` +
      `Please fix your date & time settings and restart the app.`
    );
  }
}
