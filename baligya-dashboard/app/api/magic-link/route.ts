import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { listAllAuthUsers } from '../../../lib/adminAuth';

const rateLimitMap = new Map<string, number>();
const RATE_LIMIT_MS = 60_000; // 60 seconds

function pruneMap(now: number) {
  if (rateLimitMap.size > 2000) {
    for (const [k, ts] of rateLimitMap.entries()) {
      if (now - ts >= RATE_LIMIT_MS) rateLimitMap.delete(k);
    }
  }
}

export async function POST(req: Request) {
  try {
    const { email } = await req.json();

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    const cleanEmail = email.trim().toLowerCase();

    // Rate limit check
    const now = Date.now();
    pruneMap(now);
    const lastSent = rateLimitMap.get(cleanEmail) || 0;
    if (now - lastSent < RATE_LIMIT_MS) {
      const waitSec = Math.ceil((RATE_LIMIT_MS - (now - lastSent)) / 1000);
      return NextResponse.json({ 
        error: `Please wait ${waitSec} seconds before requesting another login link.` 
      }, { status: 429 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json({ 
        error: 'SUPABASE_SERVICE_ROLE_KEY is missing in server environment.' 
      }, { status: 500 });
    }

    if (!process.env.RESEND_API_KEY) {
      return NextResponse.json({ error: 'RESEND_API_KEY is missing in server environment.' }, { status: 500 });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    rateLimitMap.set(cleanEmail, now);

    // 1. Check if email is an active store member (paginated + case-insensitive)
    const allUsers = await listAllAuthUsers(supabaseAdmin);
    const targetUser = allUsers.find((u) => (u.email || '').toLowerCase() === cleanEmail);

    // SECURITY FIX: Anti-enumeration. Always return a generic success message
    // regardless of whether the email exists or not, to prevent attackers from guessing emails.
    if (!targetUser) {
      // Intentionally delay slightly to mask timing differences
      await new Promise(resolve => setTimeout(resolve, Math.random() * 500 + 300));
      return NextResponse.json({ 
        success: true, 
        message: 'If this email has access, a login link was sent.' 
      });
    }

    const { data: memberData } = await supabaseAdmin
      .from('store_members')
      .select('id')
      .eq('user_id', targetUser.id)
      .limit(1);

    // SECURITY FIX: Anti-enumeration restored. Always return a generic success
    // message regardless of whether the email exists, so attackers cannot use
    // this endpoint to probe which emails are registered on the platform.
    if (!memberData || memberData.length === 0) {
      // Intentional delay to mask timing differences vs. the found-user path
      await new Promise(resolve => setTimeout(resolve, Math.random() * 500 + 300));
      return NextResponse.json({ 
        success: true, 
        message: 'If this email has access, a login link was sent.' 
      });
    }

    // SUSPENDED ACCOUNTS: tell the user plainly (owner-approved UX decision —
    // this reveals account existence for suspended emails only; unknown and
    // non-member emails stay generic). No email is sent — the link would be
    // rejected by Supabase at click-time anyway.
    const bannedUntil = (targetUser as any).banned_until;
    if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
      await new Promise(resolve => setTimeout(resolve, Math.random() * 500 + 300));
      return NextResponse.json({
        success: false,
        suspended: true,
        message: 'This account has been suspended. Please contact the platform administrator.'
      });
    }

    // 3. Generate magic link via Supabase Auth (always use APP_BASE_URL — never request Origin)
    const baseUrl = (process.env.APP_BASE_URL || 'https://baligya.cloud').replace(/\/+$/, '');
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: cleanEmail,
      options: {
        redirectTo: `${baseUrl}/dashboard`
      }
    });

    if (linkError) {
      console.error('[Magic Link Gen Error]', linkError);
      rateLimitMap.delete(cleanEmail);
      return NextResponse.json({ 
        error: `Supabase Error: ${linkError.message}` 
      }, { status: 500 });
    }

    const actionLink = linkData.properties?.action_link;

    if (!actionLink) {
      rateLimitMap.delete(cleanEmail);
      return NextResponse.json({ error: 'Failed to generate magic link' }, { status: 500 });
    }

    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error: resendError } = await resend.emails.send({
      from: 'Baligya POS <noreply@baligya.cloud>',
      to: cleanEmail,
      subject: '🔐 Your Baligya POS Secure Login Link',
      html: `
        <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 12px;">
          <h2 style="color: #16a34a;">Baligya POS</h2>
          <p>Click the button below to sign in to your store dashboard:</p>
          <a href="${actionLink}" style="background-color: #16a34a; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; display: inline-block; font-weight: bold;">Log In to Baligya Dashboard</a>
          <p style="color: #666; font-size: 12px; margin-top: 24px;">If you didn't request this email, you can safely ignore it.</p>
        </div>
      `
    });

    if (resendError) {
      rateLimitMap.delete(cleanEmail);
      return NextResponse.json({ error: 'Failed to send email: ' + resendError.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: 'If this email has access, a login link was sent.' });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
