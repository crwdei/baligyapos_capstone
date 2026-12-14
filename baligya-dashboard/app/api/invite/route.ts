import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { listAllAuthUsers } from '../../../lib/adminAuth';

const rateLimitMap = new Map<string, number>();
const RATE_LIMIT_MS = 60_000; // 60 seconds

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pruneMap(now: number) {
  if (rateLimitMap.size > 2000) {
    for (const [k, ts] of rateLimitMap.entries()) {
      if (now - ts >= RATE_LIMIT_MS) rateLimitMap.delete(k);
    }
  }
}

export async function POST(req: Request) {
  try {
    const { email, storeId } = await req.json();

    if (!email || !storeId) {
      return NextResponse.json({ error: 'Email and storeId are required' }, { status: 400 });
    }

    // FIX: normalize case so lookups match /api/magic-link's lowercased query.
    // (magic-link does .eq('email', cleanEmail) with toLowerCase() — storing
    // mixed-case invites here would make those users unable to log in.)
    const cleanEmail = String(email).trim().toLowerCase();

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is not set in Vercel settings yet. Please add it to send invites!'
      }, { status: 500 });
    }

    // Verify user making the request
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || authHeader === 'Bearer undefined' || authHeader === 'Bearer null') {
      return NextResponse.json({ error: 'Unauthorized: Missing session token. Please log in again.' }, { status: 401 });
    }
    const token = authHeader.replace('Bearer ', '').trim();
    const supabaseClient = createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser(token);

    if (authError || !user) {
      console.warn('[Invite API Auth Error]', authError?.message);
      return NextResponse.json({ error: 'Unauthorized: Your session has expired. Please log in again.' }, { status: 401 });
    }

    // Rate limit check based on inviter's user ID
    const now = Date.now();
    pruneMap(now);
    const lastSent = rateLimitMap.get(user.id) || 0;
    if (now - lastSent < RATE_LIMIT_MS) {
      const waitSec = Math.ceil((RATE_LIMIT_MS - (now - lastSent)) / 1000);
      return NextResponse.json({ error: `Please wait ${waitSec} seconds before sending another invite.` }, { status: 429 });
    }

    if (!process.env.RESEND_API_KEY) {
      return NextResponse.json({ error: 'RESEND_API_KEY is missing in server environment.' }, { status: 500 });
    }

    // Initialize Supabase Admin Client
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    // Check if the user is an owner of this specific storeId
    const { data: memberships } = await supabaseAdmin
      .from('store_members')
      .select('role')
      .eq('user_id', user.id)
      .eq('store_id', storeId);

    const isOwner = memberships?.some((m: any) => m.role?.toLowerCase() === 'owner');

    if (!isOwner) {
      return NextResponse.json({ error: 'Forbidden: You must be the owner of this store to invite members' }, { status: 403 });
    }

    const { data: storeData } = await supabaseAdmin.from('stores').select('store_name').eq('id', storeId).single();
    const storeName = storeData?.store_name || 'a store';
    const safeStoreName = escapeHtml(storeName);
    const safeInviterEmail = escapeHtml(user.email || 'the store owner');

    // Always build redirect URL from APP_BASE_URL — never trust request Origin header.
    const baseUrl = (process.env.APP_BASE_URL || 'https://baligya.cloud').replace(/\/+$/, '');
    let targetUserId: string | null = null;
    const resend = new Resend(process.env.RESEND_API_KEY);

    // 1. Check if already a member of this specific store (paginated + case-insensitive)
    const allUsers = await listAllAuthUsers(supabaseAdmin);
    const existingUser = allUsers.find((u) => (u.email || '').toLowerCase() === cleanEmail);

    if (existingUser) {
      const { data: existingMember } = await supabaseAdmin
        .from('store_members')
        .select('id')
        .eq('store_id', storeId)
        .eq('user_id', existingUser.id)
        .maybeSingle();

      if (existingMember) {
        return NextResponse.json({ error: 'This user is already a member of this store.' }, { status: 400 });
      }
    }

    rateLimitMap.set(user.id, now);

    let actionLink = '';
    let isExistingUser = false;
    let targetFullName = null;

    // 2. Try to generate an invite link first
    const { data: inviteData, error: inviteError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'invite',
      email: cleanEmail,
      options: {
        redirectTo: `${baseUrl}/dashboard?store_id=${encodeURIComponent(storeId)}`,
        data: {
          store_name: storeName,
          invited_by: user.email,
        }
      }
    });

    if (inviteError) {
      if (inviteError.message.includes('already been registered') || inviteError.status === 422) {
        isExistingUser = true;
      } else {
        rateLimitMap.delete(user.id);
        return NextResponse.json({ error: inviteError.message }, { status: 400 });
      }
    } else {
      targetUserId = inviteData.user?.id || null;
      actionLink = inviteData.properties?.action_link || '';
    }

    // 3. If user already exists, generate a magic link instead
    if (isExistingUser) {
      const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email: cleanEmail,
        options: { redirectTo: `${baseUrl}/dashboard?store_id=${encodeURIComponent(storeId)}` }
      });

      if (linkError) {
        rateLimitMap.delete(user.id);
        return NextResponse.json({ error: linkError.message }, { status: 400 });
      }

      targetUserId = linkData.user?.id || null;
      actionLink = linkData.properties?.action_link || '';
      targetFullName = linkData.user?.user_metadata?.full_name || linkData.user?.user_metadata?.name || null;

      // Fallback: If generateLink didn't return the user object (depends on Supabase version),
      // use the already-fetched user lookup or re-query.
      if (!targetUserId) {
        const foundUser = existingUser || (await listAllAuthUsers(supabaseAdmin)).find((u) => (u.email || '').toLowerCase() === cleanEmail);
        if (foundUser) targetUserId = foundUser.id;
      }
    }

    if (!actionLink || !targetUserId) {
      rateLimitMap.delete(user.id);
      return NextResponse.json({ error: 'Failed to generate access link. The user may not exist.' }, { status: 500 });
    }

    // Re-verify membership by resolved targetUserId before inserting so existing
    // members (or owners) are never duplicated or overwritten.
    const { data: alreadyMember } = await supabaseAdmin
      .from('store_members')
      .select('id')
      .eq('store_id', storeId)
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (alreadyMember) {
      rateLimitMap.delete(user.id);
      return NextResponse.json({ error: 'This user is already a member of this store.' }, { status: 400 });
    }

    if (storeId && targetUserId) {
      const existingFullName = targetFullName;

      // Insert into store_members for the correct storeId BEFORE sending the email
      // This ensures they are fully registered in the store even if Resend fails.
      const { error: memberError } = await supabaseAdmin.from('store_members').insert({
        store_id: storeId,
        user_id: targetUserId,
        role: 'viewer',
        email: cleanEmail,
        invited_by: user.id,
        ...(existingFullName ? { full_name: existingFullName } : {})
      });

      // Fallback if email column doesn't exist in schema
      if (memberError && memberError.message.includes('email')) {
        const { error: fallbackErr } = await supabaseAdmin.from('store_members').insert({
          store_id: storeId,
          user_id: targetUserId,
          role: 'viewer'
        });
        if (fallbackErr) {
          rateLimitMap.delete(user.id);
          return NextResponse.json({ error: `Store member creation failed: ${fallbackErr.message}` }, { status: 400 });
        }
      } else if (memberError) {
        rateLimitMap.delete(user.id);
        return NextResponse.json({ error: `Store member creation failed: ${memberError.message}` }, { status: 400 });
      }
    }

    // Send the email via Resend
    const { error: resendError } = await resend.emails.send({
      from: 'Baligya POS <noreply@baligya.cloud>',
      to: cleanEmail,
      subject: isExistingUser ? `🔐 Login to ${storeName} on Baligya POS` : `🎉 You've been invited to join ${storeName}!`,
      html: `
        <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 12px;">
          <h2 style="color: #16a34a;">Welcome to ${safeStoreName}</h2>
          <p>${isExistingUser
          ? `Good news! You have been granted access to the store <strong>${safeStoreName}</strong>. Click the button below to sign in to your dashboard:`
          : `You have been invited by <strong>${safeInviterEmail}</strong> to join the store <strong>${safeStoreName}</strong> on Baligya POS.`}</p>
          <div style="margin: 32px 0;">
            <a href="${actionLink}" style="background-color: #16a34a; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; display: inline-block; font-weight: bold;">
              ${isExistingUser ? `Access ${safeStoreName}` : 'Accept Invitation'}
            </a>
          </div>
          <p style="color: #666; font-size: 12px; border-top: 1px solid #eee; padding-top: 16px;">
            If you didn't request this email, you can safely ignore it.
          </p>
        </div>
      `
    });

    if (resendError) {
      // Return a 200 OK so the frontend refreshes the table and shows the user,
      // but include the error message so the owner knows the email didn't send.
      return NextResponse.json({
        success: true,
        message: `User added to store, but email failed to send: ${resendError.message}. They can still log in manually via baligya.cloud.`
      });
    }

    return NextResponse.json({ success: true, message: `Invitation successfully sent to ${cleanEmail}!` });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
