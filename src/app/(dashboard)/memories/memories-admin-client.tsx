"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Member = { id: string; full_name: string; email: string; status: string; created_at: string };
type Album = { id: string; title: string; description: string | null; is_published: boolean; created_at: string };
type Upload = { id: string; album_id: string; storage_path: string; original_name: string; mime_type: string; file_size: number; caption: string | null; created_at: string };

const MAX_TOTAL = 2 * 1024 * 1024 * 1024;
const MAX_IMAGE = 15 * 1024 * 1024;
const MAX_VIDEO = 200 * 1024 * 1024;
const ALLOWED = ["image/jpeg","image/png","image/webp","image/heic","video/mp4","video/quicktime","video/webm"];

export default function MemoriesAdminClient({ adminId, initialMembers, initialAlbums, initialUploads }: {
  adminId: string; initialMembers: Member[]; initialAlbums: Album[]; initialUploads: Upload[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const [members, setMembers] = useState(initialMembers);
  const [albums, setAlbums] = useState(initialAlbums);
  const [uploads, setUploads] = useState(initialUploads);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedAlbum, setSelectedAlbum] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function updateMember(id: string, status: "approved" | "rejected") {
    setBusy(true); setError(""); setNotice("");
    const update = status === "approved"
      ? { status, approved_at: new Date().toISOString(), approved_by: adminId, rejection_reason: null }
      : { status, approved_at: null, approved_by: null, rejection_reason: "Not approved by administrator" };
    const { error } = await supabase.from("memory_members").update(update).eq("id", id);
    if (error) setError(error.message);
    else { setMembers(rows => rows.map(m => m.id === id ? { ...m, status } : m)); setNotice("Membership updated."); }
    setBusy(false);
  }

  async function createAlbum(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    const { data, error } = await supabase.from("memory_albums").insert({
      title: title.trim(), description: description.trim() || null, created_by: adminId, is_published: false
    }).select("id,title,description,is_published,created_at").single();
    if (error) setError(error.message);
    else { setAlbums(rows => [data as Album, ...rows]); setTitle(""); setDescription(""); setNotice("Album created."); }
    setBusy(false);
  }

  async function togglePublish(album: Album) {
    setBusy(true); setError(""); setNotice("");
    const { error } = await supabase.from("memory_albums").update({ is_published: !album.is_published }).eq("id", album.id);
    if (error) setError(error.message);
    else { setAlbums(rows => rows.map(a => a.id === album.id ? { ...a, is_published: !a.is_published } : a)); setNotice(album.is_published ? "Album unpublished." : "Album published for approved members."); }
    setBusy(false);
  }

  async function uploadFiles(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      if (!selectedAlbum) throw new Error("Select an album first.");
      if (!files.length) throw new Error("Choose at least one file.");
      if (files.length > 10) throw new Error("A maximum of 10 files can be uploaded per request.");
      const existingBytes = uploads.reduce((sum, f) => sum + Number(f.file_size), 0);
      const newBytes = files.reduce((sum, f) => sum + f.size, 0);
      if (existingBytes + newBytes > MAX_TOTAL) throw new Error("The 2GB Memories storage quota would be exceeded.");
      for (const file of files) {
        if (!ALLOWED.includes(file.type)) throw new Error(`${file.name}: file type is not supported.`);
        if (file.type.startsWith("image/") && file.size > MAX_IMAGE) throw new Error(`${file.name}: images must be 15MB or smaller.`);
        if (file.type.startsWith("video/") && file.size > MAX_VIDEO) throw new Error(`${file.name}: videos must be 200MB or smaller.`);
      }
      const inserted: Upload[] = [];
      for (const file of files) {
        const path = `${selectedAlbum}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error: storageError } = await supabase.storage.from("rewind-memories").upload(path, file, { contentType: file.type, upsert: false });
        if (storageError) throw storageError;
        const { data, error: rowError } = await supabase.from("memory_uploads").insert({
          album_id: selectedAlbum, storage_path: path, original_name: file.name,
          mime_type: file.type, file_size: file.size, caption: caption.trim() || null, uploaded_by: adminId
        }).select("id,album_id,storage_path,original_name,mime_type,file_size,caption,created_at").single();
        if (rowError) {
          await supabase.storage.from("rewind-memories").remove([path]);
          throw rowError;
        }
        inserted.push(data as Upload);
      }
      setUploads(rows => [...inserted, ...rows]); setFiles([]); setCaption(""); setNotice(`${inserted.length} file(s) uploaded successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    }
    setBusy(false);
  }

  async function deleteUpload(file: Upload) {
    if (!window.confirm(`Delete ${file.original_name} from this gallery?`)) return;
    setBusy(true); setError(""); setNotice("");
    const { error: storageError } = await supabase.storage.from("rewind-memories").remove([file.storage_path]);
    if (storageError) { setError(storageError.message); setBusy(false); return; }
    const { error: rowError } = await supabase.from("memory_uploads").delete().eq("id", file.id);
    if (rowError) setError(rowError.message);
    else { setUploads(rows => rows.filter(x => x.id !== file.id)); setNotice("File deleted."); }
    setBusy(false);
  }

  const totalBytes = uploads.reduce((sum, f) => sum + Number(f.file_size), 0);
  const pending = members.filter(m => m.status === "pending");

  return <div className="mx-auto max-w-6xl space-y-8">
    <div><p className="text-xs font-semibold uppercase tracking-widest text-blue">Content management</p><h1 className="mt-1 text-3xl font-bold text-navy">Rewind Memories</h1><p className="mt-2 text-sm text-slate-500">Manage member approvals, event albums and private gallery files.</p></div>
    {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {notice && <div className="rounded-lg bg-green-50 p-3 text-sm text-green-700">{notice}</div>}
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-navy">Member applications</h2><p className="text-sm text-slate-500">{pending.length} waiting for approval</p></div></div>
      <div className="mt-4 divide-y divide-slate-100">
        {members.length === 0 && <p className="py-4 text-sm text-slate-500">No member applications yet.</p>}
        {members.map(m => <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div><p className="font-medium text-slate-800">{m.full_name}</p><p className="text-xs text-slate-500">{m.email}</p></div>
          <div className="flex items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${m.status === "approved" ? "bg-green-100 text-green-700" : m.status === "pending" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>{m.status}</span>{m.status !== "approved" && <button disabled={busy} onClick={() => updateMember(m.id,"approved")} className="rounded-lg bg-green-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Approve</button>}{m.status !== "rejected" && <button disabled={busy} onClick={() => updateMember(m.id,"rejected")} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50">Reject</button>}</div>
        </div>)}
      </div>
    </section>
    <section className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={createAlbum} className="card space-y-4">
        <div><h2 className="text-lg font-semibold text-navy">Create gallery</h2><p className="text-sm text-slate-500">New galleries remain hidden until published.</p></div>
        <input required maxLength={100} placeholder="Gallery title" value={title} onChange={e=>setTitle(e.target.value)} className="input-field" />
        <textarea maxLength={1000} placeholder="Short description (optional)" value={description} onChange={e=>setDescription(e.target.value)} className="input-field min-h-24" />
        <button disabled={busy} className="btn-primary">Create gallery</button>
      </form>
      <form onSubmit={uploadFiles} className="card space-y-4">
        <div><h2 className="text-lg font-semibold text-navy">Upload gallery media</h2><p className="text-sm text-slate-500">Up to 10 files per request. Images up to 15MB. Videos up to 200MB.</p></div>
        <select required value={selectedAlbum} onChange={e=>setSelectedAlbum(e.target.value)} className="input-field"><option value="">Choose gallery</option>{albums.map(a=><option key={a.id} value={a.id}>{a.title}</option>)}</select>
        <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime,video/webm" onChange={e=>setFiles(Array.from(e.target.files ?? []))} className="block w-full text-sm" />
        <input maxLength={250} placeholder="Caption for these files (optional)" value={caption} onChange={e=>setCaption(e.target.value)} className="input-field" />
        <p className="text-xs text-slate-500">{files.length} selected. Storage used: {(totalBytes / (1024 ** 3)).toFixed(2)}GB of 2GB.</p>
        <button disabled={busy || albums.length === 0} className="btn-primary"> {busy ? "Working..." : "Upload files"} </button>
      </form>
    </section>
    <section className="card">
      <h2 className="text-lg font-semibold text-navy">Published galleries</h2>
      <div className="mt-4 space-y-3">
        {albums.map(a => <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
          <div><p className="font-medium text-slate-800">{a.title}</p><p className="text-xs text-slate-500">{uploads.filter(u=>u.album_id===a.id).length} files · {a.is_published ? "Visible to approved members" : "Draft"}</p></div>
          <button disabled={busy} onClick={()=>togglePublish(a)} className="btn-secondary !px-3 !py-2 !text-xs">{a.is_published ? "Unpublish" : "Publish"}</button>
        </div>)}
        {albums.length === 0 && <p className="text-sm text-slate-500">No galleries created yet.</p>}
      </div>
    </section>
    <section className="card">
      <h2 className="text-lg font-semibold text-navy">Media library</h2>
      <div className="mt-3 divide-y divide-slate-100">
        {uploads.map(file => <div key={file.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium text-slate-800">{file.original_name}</p><p className="text-xs text-slate-500">{albums.find(a=>a.id===file.album_id)?.title ?? "Gallery"} · {(Number(file.file_size)/(1024*1024)).toFixed(1)}MB</p></div><button disabled={busy} onClick={()=>deleteUpload(file)} className="text-xs font-semibold text-red-600">Delete</button></div>)}
        {uploads.length === 0 && <p className="text-sm text-slate-500">No media uploaded yet.</p>}
      </div>
    </section>
  </div>;
}
