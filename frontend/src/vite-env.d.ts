/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL: string;
  // Needed only to complete the password reset/setup link
  // (Supabase delivers the recovery token in the redirectTo URL, and only the
  // browser JS can read it: the backend never sees that token). The anon
  // key is safe to expose in the frontend by design, protected by RLS on
  // the Supabase side. It is not a secret.
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}