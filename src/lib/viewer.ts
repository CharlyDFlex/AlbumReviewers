import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in user and their profile, resolved once per request.
 *
 * The Navbar (in the layout) and pages used to call `auth.getUser()` each on
 * their own. When the access token needed refreshing, those parallel calls
 * could disagree — one would see the session and the other wouldn't — so the
 * home page greeted a member while the Navbar still showed "Log in". Wrapping
 * the lookup in React's `cache()` makes every server component in the same
 * render share a single answer.
 */
export const getViewer = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, profile: null };

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("username, role")
    .eq("id", user.id)
    .maybeSingle();
  if (!error) return { user, profile };

  // A database missing `role` (migration not run yet) rejects the whole
  // query: still give the nav the username, as a plain member.
  const { data: basic } = await supabase
    .from("profiles")
    .select("username")
    .eq("id", user.id)
    .maybeSingle();
  return { user, profile: basic ? { ...basic, role: "user" as const } : null };
});
