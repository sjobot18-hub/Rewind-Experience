import { createBrowserClient } from "@supabase/ssr";

/**
 * Memories has its own browser auth cookie so signing up, signing in, or
 * signing out of the public gallery never replaces the Rewind admin session.
 * Keep this client separate from the shared dashboard Supabase client.
 */
export function createMemoriesClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      isSingleton: false,
      cookieOptions: {
        name: "rewind-memories-auth",
        path: "/",
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      },
    }
  );
}
