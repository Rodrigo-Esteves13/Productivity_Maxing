import { createClient } from '@supabase/supabase-js';

// Used ONLY by the ResetPassword.tsx page, to complete the recovery
// session that comes in the email link (Supabase handles that via URL
// hash/query automatically, `detectSessionInUrl: true`) and then call
// supabase.auth.updateUser({ password }). The rest of the app never uses this
// client. The normal session is always our HttpOnly cookie + JWT
// (see api/client.ts), not the Supabase session.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // Does not crash the whole app (only the reset page needs this),
  // but warns loudly in the console instead of failing silently later.
  console.error(
    'VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY missing: the password reset page will not work.',
  );
}

export const supabase = createClient(supabaseUrl ?? '', supabaseAnonKey ?? '', {
  auth: {
    // The normal app does not use persisted Supabase sessions (see the comment
    // above), so there is no point storing this in localStorage.
    persistSession: false,
    detectSessionInUrl: true,
  },
});