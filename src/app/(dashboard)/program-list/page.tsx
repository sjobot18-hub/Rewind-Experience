import { createClient } from "@/lib/supabase/server";
import { getCurrentAdmin, getActiveEvent } from "@/lib/currentAdmin";
import ProgramListClient from "./program-list-client";
import type { ProgramItem } from "./program-list-client";

export default async function ProgramListPage() {
  const { isOwner, permissions, user } = await getCurrentAdmin();
  const activeEvent = await getActiveEvent();
  if (!activeEvent) return <p className="text-slate-500">No active event selected.</p>;

  const supabase = createClient();
  const { data, error } = await supabase
    .from("program_items")
    .select("*")
    .eq("event_id", activeEvent.id)
    .order("sort_order", { ascending: true })
    .order("starts_at", { ascending: true });

  return (
    <ProgramListClient
      initialItems={(data as ProgramItem[]) ?? []}
      loadError={error?.message ?? null}
      event={activeEvent}
      eventId={activeEvent.id}
      adminId={user.id}
      canManage={isOwner || permissions.includes("manage_event_settings")}
    />
  );
}
