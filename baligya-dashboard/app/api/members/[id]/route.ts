import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const resolvedParams = await params;
    const memberId = resolvedParams.id;
    if (!memberId) {
      return NextResponse.json({ error: 'Member ID is required' }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    // 1. Verify User Session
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

    // Use Service Role for DB operations to bypass RLS safely after our manual checks
    const dbClient = serviceRoleKey
      ? createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
      : createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } } });

    // 2. Fetch the target member to get their store_id, role, and user_id
    const { data: targetMember, error: fetchError } = await dbClient
      .from('store_members')
      .select('*')
      .eq('id', memberId)
      .single();

    if (fetchError || !targetMember) {
      return NextResponse.json({ error: 'Member not found.' }, { status: 404 });
    }

    // 3. Verify the requesting user is an OWNER of this store
    const { data: requesterMembership, error: reqError } = await dbClient
      .from('store_members')
      .select('role')
      .eq('user_id', user.id)
      .eq('store_id', targetMember.store_id)
      .single();

    if (reqError || !requesterMembership || (requesterMembership.role || '').toLowerCase() !== 'owner') {
      return NextResponse.json({ error: 'Forbidden: Only store owners can remove members.' }, { status: 403 });
    }

    // 4. Protection: Cannot delete yourself
    if (targetMember.user_id === user.id) {
      return NextResponse.json({ error: 'Forbidden: You cannot remove yourself.' }, { status: 403 });
    }

    // 5. Protection: Prevent deleting the last owner
    if ((targetMember.role || '').toLowerCase() === 'owner') {
      const { data: owners } = await dbClient
        .from('store_members')
        .select('id')
        .eq('store_id', targetMember.store_id)
        .eq('role', 'owner');

      if (owners && owners.length <= 1) {
        return NextResponse.json({ error: 'Forbidden: Cannot remove the last owner of the store.' }, { status: 403 });
      }
    }

    // 6. Execute Deletion
    const { error: deleteError } = await dbClient
      .from('store_members')
      .delete()
      .eq('id', memberId);

    if (deleteError) {
      throw deleteError;
    }

    return NextResponse.json({ success: true, message: 'Member removed successfully.' });
  } catch (err: any) {
    console.error('Member delete error:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}
