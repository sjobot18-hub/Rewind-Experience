"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createMemoriesClient } from "@/lib/supabase/memories-client";

type Member = { id: string; full_name: string; email: string; status: string };
type Media = { id: string; storage_path: string; original_name: string; mime_type: string; caption: string | null };
type Album = { id: string; title: string; description: string | null; created_at: string; memory_uploads: Media[] };

export default function MemoriesPage() {
  const supabase = useMemo(() => createMemoriesClient(), []);
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [signed, setSigned] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const loadMemberArea = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      setUser(null); setMember(null); setAlbums([]); setLoading(false); return;
    }
    setUser({ id: auth.user.id, email: auth.user.email });
    const { data: profile, error: profileError } = await supabase
      .from("memory_members").select("id,full_name,email,status").eq("id", auth.user.id).maybeSingle();
    if (profileError) { setError("Could not load your Memories membership."); setLoading(false); return; }
    if (!profile) { setMember(null); setLoading(false); return; }
    setMember(profile as Member);
    if (profile.status !== "approved") { setAlbums([]); setLoading(false); return; }

    const { data, error: albumError } = await supabase
      .from("memory_albums")
      .select("id,title,description,created_at,memory_uploads(id,storage_path,original_name,mime_type,caption)")
      .eq("is_published", true)
      .order("created_at", { ascending: false });
    if (albumError) { setError("Could not load the galleries."); setLoading(false); return; }
    const rows = (data ?? []) as Album[];
    setAlbums(rows);
    const paths = rows.flatMap(a => a.memory_uploads ?? []);
    const entries = await Promise.all(paths.map(async file => {
      const { data: signedData } = await supabase.storage.from("rewind-memories").createSignedUrl(file.storage_path, 900);
      return signedData?.signedUrl ? [file.id, signedData.signedUrl] as const : null;
    }));
    const urlMap: Record<string, string> = {};
    entries.forEach(entry => { if (entry) urlMap[entry[0]] = entry[1]; });
    setSigned(urlMap);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    loadMemberArea();
    const { data } = supabase.auth.onAuthStateChange(() => { loadMemberArea(); });
    return () => data.subscription.unsubscribe();
  }, [loadMemberArea, supabase]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(""); setMessage(""); setLoading(true);
    if (mode === "signup") {
      const { error: signUpError } = await supabase.auth.signUp({
        email, password,
        options: {
          data: { account_type: "memory_member", full_name: name.trim() },
          emailRedirectTo: `${window.location.origin}/memories`,
        },
      });
      if (signUpError) setError(signUpError.message);
      else setMessage("Check your email and confirm your address. Your membership will remain pending until an administrator approves it.");
    } else {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) setError("Email or password is incorrect, or your email has not been verified.");
      else await loadMemberArea();
    }
    setLoading(false);
  }

  async function logout() {
    await supabase.auth.signOut();
    setUser(null); setMember(null); setAlbums([]); setSigned({});
  }

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <div className="mx-auto max-w-6xl px-5 py-10 md:py-16">
        <div className="mb-10 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.28em] text-amber-300">The Rewind Experience</p>
            <h1 className="mt-2 text-3xl font-semibold md:text-5xl">Rewind Memories</h1>
            <p className="mt-3 max-w-xl text-sm text-slate-300">The moments, faces and stories from every Rewind gathering, all in one place.</p>
          </div>
          {user && <button onClick={logout} className="rounded-lg border border-white/20 px-4 py-2 text-sm">Log out</button>}
        </div>

        {loading ? <p className="text-slate-300">Loading Memories...</p> : !user ? (
          <div className="max-w-md rounded-2xl border border-white/10 bg-white/[0.06] p-6">
            <div className="mb-5 flex gap-2">
              <button onClick={() => setMode("login")} className={`rounded-lg px-4 py-2 text-sm ${mode === "login" ? "bg-amber-300 text-slate-950" : "bg-white/10"}`}>Log in</button>
              <button onClick={() => setMode("signup")} className={`rounded-lg px-4 py-2 text-sm ${mode === "signup" ? "bg-amber-300 text-slate-950" : "bg-white/10"}`}>Create account</button>
            </div>
            <form onSubmit={submit} className="space-y-4">
              {mode === "signup" && <label className="block text-sm">Full name<input required value={name} onChange={e=>setName(e.target.value)} className="mt-1 w-full rounded-lg border border-white/20 bg-slate-900 px-3 py-3 text-white" /></label>}
              <label className="block text-sm">Email address<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-white/20 bg-slate-900 px-3 py-3 text-white" /></label>
              <label className="block text-sm">Password<input required minLength={8} type="password" value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-white/20 bg-slate-900 px-3 py-3 text-white" /></label>
              {error && <p className="text-sm text-red-300">{error}</p>}
              {message && <p className="text-sm text-emerald-300">{message}</p>}
              <button disabled={loading} className="w-full rounded-lg bg-amber-300 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{mode === "signup" ? "Create Memories account" : "Log in"}</button>
            </form>
            <p className="mt-4 text-xs leading-5 text-slate-400">Email verification is required. New accounts are reviewed by the Rewind team before gallery access is granted.</p>
          </div>
        ) : !member ? (
          <div className="max-w-md rounded-2xl border border-white/10 bg-white/[0.06] p-6">
            <h2 className="text-xl font-semibold">No Memories membership found</h2>
            <p className="mt-2 text-sm leading-6 text-slate-300">This login does not have a Memories membership profile. Create a separate Memories account to request access. Your Rewind admin login is kept separate.</p>
            {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
            <button onClick={logout} className="mt-5 w-full rounded-lg bg-amber-300 px-4 py-3 font-semibold text-slate-950">Continue to Memories registration</button>
          </div>
        ) : member.status !== "approved" ? (
          <div className="max-w-xl rounded-2xl border border-white/10 bg-white/[0.06] p-6">
            <p className="text-xs uppercase tracking-widest text-amber-300">Membership status</p>
            <h2 className="mt-2 text-2xl font-semibold">{member.status === "pending" ? "Awaiting approval" : member.status === "rejected" ? "Application not approved" : "Access suspended"}</h2>
            <p className="mt-3 text-sm leading-6 text-slate-300">{member.status === "pending" ? "Your email is verified. An administrator still needs to approve your membership before you can view the galleries." : "Please contact the Rewind team if you believe this status is incorrect."}</p>
          </div>
        ) : (
          <section>
            <div className="mb-7">
              <p className="text-sm text-slate-300">Welcome back, {member.full_name}</p>
              <h2 className="mt-1 text-2xl font-semibold">Your memory archive</h2>
            </div>
            {albums.length === 0 ? <p className="rounded-xl border border-white/10 p-6 text-slate-300">No published galleries yet. Check back soon.</p> : (
              <div className="space-y-10">
                {albums.map(album => (
                  <section key={album.id}>
                    <h3 className="text-xl font-semibold">{album.title}</h3>
                    {album.description && <p className="mt-1 text-sm text-slate-400">{album.description}</p>}
                    <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                      {(album.memory_uploads ?? []).map(file => (
                        <div key={file.id} className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.05]">
                          {signed[file.id] ? file.mime_type.startsWith("video/") ? <video controls preload="metadata" className="aspect-square w-full object-cover" src={signed[file.id]} /> : <a href={signed[file.id]} target="_blank" rel="noreferrer"><img src={signed[file.id]} alt={file.caption || file.original_name} className="aspect-square w-full object-cover" /></a> : <div className="aspect-square animate-pulse bg-white/10" />}
                          {file.caption && <p className="p-2 text-xs text-slate-300">{file.caption}</p>}
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
