/** Demo mode = no Supabase credentials. Everything still works against an in-memory store. */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const IS_DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;
