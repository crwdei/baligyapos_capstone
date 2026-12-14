import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  try {
    const { name } = await req.json();

    if (!name || !name.trim()) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return NextResponse.json({ error: 'Unauthorized: Missing Authorization header' }, { status: 401 });
    }

    const token = authHeader.replace('Bearer ', '');
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    // Verify token with anon client
    const supabaseAnon = createClient(supabaseUrl, anonKey);
    const { data: { user }, error: authError } = await supabaseAnon.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized: Invalid token' }, { status: 401 });
    }

    const trimmedName = name.trim();

    if (serviceRoleKey) {
      // Use Admin Client with Service Role Key to bypass RLS restrictions
      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false }
      });

      // 1. Update Supabase Auth user_metadata
      const { error: authUpdateErr } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
        user_metadata: { ...user.user_metadata, full_name: trimmedName }
      });
      if (authUpdateErr) {
        console.error('Failed to update auth user_metadata:', authUpdateErr);
        return NextResponse.json({ error: authUpdateErr.message }, { status: 500 });
      }

      // 2. Update all store_members rows for this user (full_name and email)
      const updateData: any = { full_name: trimmedName };
      if (user.email) {
        updateData.email = user.email;
      }

      const { error: dbError } = await supabaseAdmin
        .from('store_members')
        .update(updateData)
        .eq('user_id', user.id);

      if (dbError) {
        console.error('Failed to update store_members via admin client:', dbError);
        return NextResponse.json({ error: dbError.message }, { status: 500 });
      }
    } else {
      // Fallback: update store_members via RLS with user's bearer token
      // (Auth metadata is updated directly on the client where the session lives.)
      const supabaseUser = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } }
      });

      const updateData: any = { full_name: trimmedName };
      if (user.email) updateData.email = user.email;

      const { error: dbError } = await supabaseUser
        .from('store_members')
        .update(updateData)
        .eq('user_id', user.id);

      if (dbError) {
        console.error('Failed to update store_members via user client:', dbError);
        return NextResponse.json({ error: dbError.message }, { status: 500 });
      }
    }

    return NextResponse.json({ success: true, name: trimmedName });
  } catch (err: any) {
    console.error('Profile API error:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}
