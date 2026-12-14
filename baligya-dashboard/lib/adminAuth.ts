import { createHash, timingSafeEqual } from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

// ────────────────────────────────────────────────────────────────────
// Shared security gate for ALL /api/admin/* routes.
// Extracted from /api/admin/overview/route.ts so that every admin route
// gets identical protection automatically.
//
// Access requires EITHER:
//   A) the shared developer passcode (x-dev-passcode header), OR
//   B) a valid Supabase session whose email is listed in the
//      PLATFORM_ADMIN_EMAILS environment variable (comma-separated).
// ────────────────────────────────────────────────────────────────────

const rateLimitMap = new Map<string, number>();
const failedPasscodeMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_MS = 60_000; // 60 seconds (per serverless instance)
const FAILED_PASSCODE_MAX = 10;
const FAILED_PASSCODE_WINDOW_MS = 5 * 60_000; // 5 minutes
const MAX_MAP_ENTRIES = 2_000;

function timingSafeEqualStrings(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a).digest();
  const hashB = createHash('sha256').update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function pruneExpiredRateLimits(now: number) {
  if (rateLimitMap.size > MAX_MAP_ENTRIES) {
    for (const [k, ts] of rateLimitMap.entries()) {
      if (now - ts >= RATE_LIMIT_MS) rateLimitMap.delete(k);
    }
  }
  if (failedPasscodeMap.size > MAX_MAP_ENTRIES) {
    for (const [k, rec] of failedPasscodeMap.entries()) {
      if (now >= rec.resetAt) failedPasscodeMap.delete(k);
    }
  }
}

export async function listAllAuthUsers(
  client: SupabaseClient,
  maxPages = 20
): Promise<Array<{ id: string; email?: string; user_metadata?: Record<string, any>; banned_until?: string | null }>> {
  const all: Array<{ id: string; email?: string; user_metadata?: Record<string, any>; banned_until?: string | null }> = [];
  const perPage = 1000;
  for (let page = 1; page <= maxPages; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage });
    if (error || !data?.users || data.users.length === 0) break;
    all.push(...(data.users as any[]));
    if (data.users.length < perPage) break;
  }
  return all;
}

export interface AdminActor {
  email: string;
  userId: string | null;
  viaPasscode: boolean;
}

export interface AdminAuthSuccess {
  ok: true;
  actor: AdminActor;
}

export interface AdminAuthFailure {
  ok: false;
  response: NextResponse;
}

/**
 * Verifies admin credentials and applies per-identity rate limiting.
 * Returns either `{ ok: true, actor }` or `{ ok: false, response }` where
 * `response` is a ready-to-return NextResponse (401/403/429/500).
 */
export async function requireAdmin(
  req: Request,
  rateLimitMessage = 'before trying again.',
  bucket = 'admin',
  opts: { skipRateLimit?: boolean; windowMs?: number } = {}
): Promise<AdminAuthSuccess | AdminAuthFailure> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  const devPasscode = req.headers.get('x-dev-passcode');
  const authHeader = req.headers.get('Authorization');
  const userToken = authHeader ? authHeader.replace('Bearer ', '').trim() : null;
  const expectedPasscode = (process.env.ADMIN_DEV_PASSCODE || '').trim();
  const adminEmails = getPlatformAdminEmails();

  if (!expectedPasscode && adminEmails.length === 0) {
    return {
      ok: false,
      response: NextResponse.json({
        error: 'ADMIN_DEV_PASSCODE or PLATFORM_ADMIN_EMAILS must be configured in environment variables.'
      }, { status: 500 })
    };
  }

  let rateKey: string;
  let actor: AdminActor;

  if (devPasscode !== null) {
    // Path A: developer passcode
    const now = Date.now();
    pruneExpiredRateLimits(now);
    const ipKey = `fail:${getClientIp(req)}`;
    const failRec = failedPasscodeMap.get(ipKey);
    if (failRec && now < failRec.resetAt && failRec.count >= FAILED_PASSCODE_MAX) {
      const waitSec = Math.ceil((failRec.resetAt - now) / 1000);
      return {
        ok: false,
        response: NextResponse.json(
          { error: `Too many failed passcode attempts. Please wait ${waitSec}s.` },
          { status: 429 }
        )
      };
    }

    const trimmedPasscode = devPasscode.trim();
    if (!expectedPasscode || !trimmedPasscode || !timingSafeEqualStrings(trimmedPasscode, expectedPasscode)) {
      const nextCount = failRec && now < failRec.resetAt ? failRec.count + 1 : 1;
      const nextReset = failRec && now < failRec.resetAt ? failRec.resetAt : now + FAILED_PASSCODE_WINDOW_MS;
      failedPasscodeMap.set(ipKey, { count: nextCount, resetAt: nextReset });
      return {
        ok: false,
        response: NextResponse.json({ error: 'Unauthorized: Incorrect developer passcode' }, { status: 401 })
      };
    }
    failedPasscodeMap.delete(ipKey);
    rateKey = 'passcode';
    actor = { email: 'dev-passcode', userId: null, viaPasscode: true };
  } else if (userToken && userToken !== 'undefined' && userToken !== 'null') {
    // Path B: authenticated platform administrator (email allowlist)
    const authClient = createClient(supabaseUrl, anonKey);
    const { data: { user }, error: userError } = await authClient.auth.getUser(userToken);
    if (userError || !user) {
      return {
        ok: false,
        response: NextResponse.json({ error: 'Unauthorized: Invalid or expired session.' }, { status: 401 })
      };
    }
    const email = (user.email || '').toLowerCase();
    if (!adminEmails.includes(email)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Forbidden: This account is not a platform administrator.' },
          { status: 403 }
        )
      };
    }
    rateKey = user.id;
    actor = { email, userId: user.id, viaPasscode: false };
  } else {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unauthorized: Missing developer passcode or authorization token' },
        { status: 401 }
      )
    };
  }

  // Rate limit PER BUCKET per caller identity (per serverless instance).
  // Buckets isolate endpoints from each other — e.g. a mutation must never
  // consume the read budget of a subsequent list refresh. This mirrors the
  // original design where each route owned its own rate-limit map.
  // Cheap manual-refresh reads (e.g. audit trail) may opt out entirely.
  if (!opts.skipRateLimit) {
    // Destructive mutations keep the strict 60s window; cheap reads may
    // opt into a shorter one (the unlock probe counts as a read hit, so a
    // short read window keeps "first diagnostics click" from failing).
    const windowMs = opts.windowMs ?? RATE_LIMIT_MS;
    const now = Date.now();
    pruneExpiredRateLimits(now);
    const bucketKey = `${bucket}:${rateKey}`;
    const lastHit = rateLimitMap.get(bucketKey) || 0;
    if (now - lastHit < windowMs) {
      const waitSec = Math.ceil((windowMs - (now - lastHit)) / 1000);
      return {
        ok: false,
        response: NextResponse.json({ error: `Please wait ${waitSec}s ${rateLimitMessage}` }, { status: 429 })
      };
    }
    rateLimitMap.set(bucketKey, now);
  }

  return { ok: true, actor };
}

/**
 * Creates a Supabase client suitable for admin operations.
 * Uses the service-role key (bypasses RLS) when available; otherwise falls
 * back to the anon key. Callers MUST check hasServiceKey before performing
 * destructive mutations.
 */
export function createAdminDbClient(): { client: SupabaseClient; hasServiceKey: boolean } {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (serviceRoleKey) {
    return {
      client: createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false }
      }),
      hasServiceKey: true
    };
  }

  return {
    client: createClient(supabaseUrl, anonKey),
    hasServiceKey: false
  };
}

/**
 * Returns normalized email allowlist from PLATFORM_ADMIN_EMAILS.
 */
export function getPlatformAdminEmails(): string[] {
  return (process.env.PLATFORM_ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Returns true if the given Auth user is the active admin caller or listed
 * in PLATFORM_ADMIN_EMAILS and must never be deleted by automated cleanup.
 */
export function isProtectedAdminUser(
  userId: string,
  email: string | null | undefined,
  actorUserId: string | null
): boolean {
  if (actorUserId && userId === actorUserId) return true;
  const cleanEmail = (email || '').trim().toLowerCase();
  return cleanEmail ? getPlatformAdminEmails().includes(cleanEmail) : false;
}

/**
 * Recursively deletes files under `prefix` in the `pos_backups` storage
 * bucket while leaving the bucket itself intact.
 */
export async function clearBackupFolder(
  client: SupabaseClient,
  prefix = ''
): Promise<{ filesDeleted: number; foldersCleared: number }> {
  let filesDeleted = 0;
  let foldersCleared = 0;

  try {
    const PAGE_SIZE = 1000;
    const MAX_PAGES = 50;
    let offset = 0;

    for (let iter = 0; iter < MAX_PAGES; iter++) {
      const { data: items, error } = await client.storage
        .from('pos_backups')
        .list(prefix, { limit: PAGE_SIZE, offset });
      if (error) {
        console.warn('[admin-storage] Backup list warning:', prefix || '/', error.message);
        break;
      }
      if (!items || items.length === 0) break;

      const filePaths: string[] = [];
      let subDeletedInPage = 0;
      for (const item of items) {
        const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
        if (item.id === null) {
          const sub = await clearBackupFolder(client, fullPath);
          filesDeleted += sub.filesDeleted;
          subDeletedInPage += sub.filesDeleted;
          foldersCleared += sub.foldersCleared + 1;
        } else {
          filePaths.push(fullPath);
        }
      }

      let removedFilesInPage = 0;
      if (filePaths.length > 0) {
        const { error: removeErr } = await client.storage.from('pos_backups').remove(filePaths);
        if (removeErr) {
          console.warn('[admin-storage] Backup remove warning:', prefix || '/', removeErr.message);
        } else {
          filesDeleted += filePaths.length;
          removedFilesInPage = filePaths.length;
        }
      }

      if (items.length < PAGE_SIZE) break;
      // Advance offset when nothing was removed on this page to avoid re-scanning unchanged items.
      if (removedFilesInPage === 0 && subDeletedInPage === 0) {
        offset += PAGE_SIZE;
      }
    }
  } catch (err) {
    console.warn('[admin-storage] Backup cleanup warning:', err);
  }

  return { filesDeleted, foldersCleared };
}
