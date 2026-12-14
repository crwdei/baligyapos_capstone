export async function getTrustedTime(timeoutMs = 8000): Promise<Date | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // A lightweight HEAD request to get the Date header from the server
    const res = await fetch("https://www.google.com", {
      method: "HEAD",
      cache: "no-cache",
      signal: controller.signal,
    });

    const dateHeader = res.headers.get("date");
    if (dateHeader) {
      const serverTime = new Date(dateHeader);
      if (!Number.isNaN(serverTime.getTime())) {
        return serverTime;
      }
    }
    return null;
  } catch {
    // Offline, aborted timeout, or network error
    return null;
  } finally {
    clearTimeout(timer);
  }
}
