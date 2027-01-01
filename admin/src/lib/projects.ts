import type { SupabaseClient } from "@supabase/supabase-js";

// PostgREST `or` filter for the tasks table that leaves out tasks belonging to
// archived projects. Tasks without a project are kept (a plain NOT IN would
// drop them, since null never matches).
export async function activeProjectTasksFilter(supabase: SupabaseClient): Promise<string> {
  const { data } = await supabase.from("projects").select("id").not("archived_at", "is", null);
  const ids = (data ?? []).map((p) => p.id as string);
  return ids.length
    ? `project_id.is.null,project_id.not.in.(${ids.join(",")})`
    : "project_id.is.null,project_id.not.is.null";
}
