import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { listAllAuthUsers } from '../../../lib/adminAuth';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const storeId = searchParams.get('storeId');

    if (!storeId) {
      return NextResponse.json({ error: 'storeId parameter is required' }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    // SECURITY FIX: Must have a valid session to call this endpoint
    const authHeader = req.headers.get('Authorization');
    const token = authHeader ? authHeader.replace('Bearer ', '') : null;
    
    if (!token || token === 'undefined' || token === 'null') {
      return NextResponse.json({ error: 'Unauthorized: Missing session token.' }, { status: 401 });
    }

    const authClient = createClient(supabaseUrl, anonKey);
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized: Invalid or expired session.' }, { status: 401 });
    }

    let dbClient;
    if (serviceRoleKey) {
      dbClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false }
      });
      
      // Since we are using service role which bypasses RLS, we MUST manually verify 
      // if the calling user is a member of the requested storeId.
      const { data: membership } = await dbClient
        .from('store_members')
        .select('id')
        .eq('user_id', user.id)
        .eq('store_id', storeId)
        .maybeSingle();
        
      if (!membership) {
        return NextResponse.json({ error: 'Forbidden: You do not have access to this store.' }, { status: 403 });
      }
    } else {
      // If no service key, rely on RLS with the user's token
      dbClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } }
      });
    }

    // 1. Fetch store_members for target store
    const { data: members, error } = await dbClient
      .from('store_members')
      .select('*')
      .eq('store_id', storeId);

    if (error) {
      console.error('Error fetching store_members:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!members || members.length === 0) {
      return NextResponse.json({ members: [] });
    }

    // 2. Cross-reference with Supabase Auth Admin listUsers to populate missing full_name or email
    if (serviceRoleKey) {
      try {
        const allUsers = await listAllAuthUsers(dbClient);
        const userMap = new Map<string, any>();
        allUsers.forEach((u) => {
          userMap.set(u.id, u);
        });

        const enrichedMembers = members.map((m: any) => {
          const authUser = userMap.get(m.user_id);
          const fullName = m.full_name || authUser?.user_metadata?.full_name || authUser?.user_metadata?.name || null;
          const email = m.email || authUser?.email || null;

          return {
            ...m,
            full_name: fullName,
            email: email
          };
        });

        return NextResponse.json({ members: enrichedMembers });
      } catch (authErr) {
        console.warn('Could not list users in members API:', authErr);
      }
    }

    return NextResponse.json({ members });
  } catch (err: any) {
    console.error('Members API error:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}
