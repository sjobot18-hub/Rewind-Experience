import { redirect } from "next/navigation";
import { getCurrentAdmin, can } from "@/lib/currentAdmin";
import { createClient } from "@/lib/supabase/server";
import MemoriesAdminClient from "./memories-admin-client";

export default async function MemoriesAdminPage() {
  const { user, permissions, isOwner } = await getCurrentAdmin();
  if (!can(permissions, isOwner, "manage_memories")) redirect("/dashboard");
  const supabase = createClient();
  const [{ data: members }, { data: albums }, { data: uploads }] = await Promise.all([
    supabase.from("memory_members").select("id,full_name,email,status,created_at").order("created_at", { ascending: false }),
    supabase.from("memory_albums").select("id,title,description,is_published,created_at").order("created_at", { ascending: false }),
    supabase.from("memory_uploads").select("id,album_id,storage_path,original_name,mime_type,file_size,caption,created_at").order("created_at", { ascending: false }),
  ]);

  return <MemoriesAdminClient
    adminId={user.id}
    initialMembers={members ?? []}
    initialAlbums={albums ?? []}
    initialUploads={uploads ?? []}
  />;
}
