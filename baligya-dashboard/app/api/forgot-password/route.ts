import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { listAllAuthUsers } from '../../../lib/adminAuth';

// ────────────────────────────────────────────────────────────────────
// POST /api/forgot-password   body: { email }
// Self-service password reset for STORE OWNERS.
//
// SECURITY:
//   * Verify user + owner role + suspension BEFORE calling generateLink,
//     so non-owners (viewers) never have a pending magic link overwritten.
//   * Anti-enumeration: unknown emails and non-owners receive the same
//     generic response with a timing mask (matching /api/magic-link).
//   * Suspended owners receive the explicit suspended notice (matching
//     /api/magic-link's owner-approved UX decision).
//   * The emailed link is built from APP_BASE_URL — NEVER the request
//     Origin header.
// ────────────────────────────────────────────────────────────────────

const rateLimitMap = new Map<string, number>();
const RATE_LIMIT_MS = 60_000; // 60 seconds (per serverless instance)
const GENERIC_MESSAGE = 'If this email belongs to a store owner account, a password reset link was sent.';

function maskTiming() {
  return new Promise((resolve) => setTimeout(resolve, Math.random() * 500 + 300));
}

function genericResponse() {
  return NextResponse.json({ success: true, message: GENERIC_MESSAGE });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const cleanEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (!cleanEmail) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    // Rate limit check
    const now = Date.now();
    if (rateLimitMap.size > 2000) {
      for (const [k, ts] of rateLimitMap.entries()) {
        if (now - ts >= RATE_LIMIT_MS) rateLimitMap.delete(k);
      }
    }
    const lastSent = rateLimitMap.get(cleanEmail) || 0;
    if (now - lastSent < RATE_LIMIT_MS) {
      const waitSec = Math.ceil((RATE_LIMIT_MS - (now - lastSent)) / 1000);
      return NextResponse.json({
        error: `Please wait ${waitSec} seconds before requesting another reset link.`
      }, { status: 429 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is missing in server environment.' }, { status: 500 });
    }
    if (!process.env.RESEND_API_KEY) {
      return NextResponse.json({ error: 'RESEND_API_KEY is missing in server environment.' }, { status: 500 });
    }

    rateLimitMap.set(cleanEmail, now);

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    // 1. Find user first (before calling generateLink so we never overwrite
    // a viewer's pending magic-link token).
    const allUsers = await listAllAuthUsers(supabaseAdmin);
    const targetUser = allUsers.find((u) => (u.email || '').toLowerCase() === cleanEmail);

    if (!targetUser) {
      await maskTiming();
      return genericResponse();
    }

    // 2. Owners only — invited partners (viewers) sign in with magic links.
    const { data: ownerRows } = await supabaseAdmin
      .from('store_members')
      .select('id')
      .eq('user_id', targetUser.id)
      .eq('role', 'owner')
      .limit(1);

    if (!ownerRows || ownerRows.length === 0) {
      await maskTiming();
      return genericResponse();
    }

    // 3. Suspended accounts: match /api/magic-link's explicit notice.
    const bannedUntil = (targetUser as { banned_until?: string | null }).banned_until;
    if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
      await maskTiming();
      return NextResponse.json({
        success: false,
        suspended: true,
        message: 'This account has been suspended. Please contact the platform administrator.'
      });
    }

    // 4. Generate single-use recovery token (no email sent by Supabase).
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'recovery',
      email: cleanEmail,
    });

    const hashedToken = linkData?.properties?.hashed_token;
    if (linkError || !hashedToken) {
      console.error('[Forgot Password] generateLink error:', linkError?.message);
      rateLimitMap.delete(cleanEmail);
      return NextResponse.json({ error: 'Failed to generate password reset link.' }, { status: 500 });
    }

    const baseUrl = (process.env.APP_BASE_URL || 'https://baligya.cloud').replace(/\/+$/, '');
    const resetUrl = `${baseUrl}/reset-password?token_hash=${encodeURIComponent(hashedToken)}&type=recovery`;

    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error: resendError } = await resend.emails.send({
      from: 'Baligya POS <noreply@baligya.cloud>',
      to: cleanEmail,
      subject: '🔑 Reset your Baligya POS password',
      html: `
        <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 12px;">
          <h2 style="color: #16a34a;">Baligya POS</h2>
          <p>We received a request to reset the password for your store owner account.</p>
          <a href="${resetUrl}" style="background-color: #16a34a; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; display: inline-block; font-weight: bold;">Set a New Password</a>
          <p style="color: #666; font-size: 12px; margin-top: 24px;">This link works once. You can use your new password on both the web dashboard and the Baligya POS mobile app.</p>
          <p style="color: #666; font-size: 12px;">If you didn't request this, you can safely ignore this email — your password won't change.</p>
        </div>
      `
    });

    if (resendError) {
      console.error('[Forgot Password] Resend error:', resendError.message);
      rateLimitMap.delete(cleanEmail);
      return NextResponse.json({ error: 'Failed to send email: ' + resendError.message }, { status: 500 });
    }

    return genericResponse();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
