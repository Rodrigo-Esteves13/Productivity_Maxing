import { Injectable } from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';

// The two Supabase clients used by the authentication module, created only once.
// Before, they lived inside AuthService (1000+ lines).
@Injectable()
export class SupabaseClientsService {
  // The anon key is enough for signUp/signInWithPassword, they are the same public
  // endpoints supabase-js would use in the browser, not admin operations.
  readonly anon: ReturnType<typeof createClient>;
  // Separate client with the Service Role Key: only this one has permission to
  // write/delete in the avatars bucket regardless of the RLS policies and to use the
  // Supabase Auth Admin API (needed because not all users go through Supabase Auth -
  // Google/GitHub/Discord OAuth never creates a Supabase session, only
  // email+password goes through there).
  readonly admin: ReturnType<typeof createClient>;

  constructor() {
    this.anon = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_ANON_KEY!,
    );
    this.admin = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
  }
}
