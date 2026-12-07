"use client";

import { useMemo, useState } from "react";
import { jsPDF } from "jspdf";
import { EventRecord } from "@/lib/types";
import { createClient } from "@/lib/supabase/client";

export interface ProgramItem {
  id: string;
  event_id: string;
  location: "beach" | "apartment";
  activity: string;
  description: string | null;
  starts_at: string | null;
  ends_at: string | null;
  person_in_charge: string | null;
  sort_order: number;
  created_by: string | null;
}

type Location = "beach" | "apartment";
type FormState = {
  activity: string;
  description: string;
  starts_at: string;
  ends_at: string;
  person_in_charge: string;
};

const emptyForm: FormState = {
  activity: "",
  description: "",
  starts_at: "",
  ends_at: "",
  person_in_charge: "",
};

const locationLabel = (location: Location) =>
  location === "beach" ? "Beach Programme" : "Apartment Programme";

function timeLabel(value: string | null) {
  if (!value) return "Time not set";
  const [hour, minute] = value.slice(0, 5).split(":").map(Number);
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

function eventDateLabel(event: EventRecord) {
  if (!event.event_date) return "";
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric", month: "long", year: "numeric",
  }).format(new Date(event.event_date + "T00:00:00"));
}

export default function ProgramListClient({
  initialItems,
  loadError,
  event,
  eventId,
  adminId,
  canManage,
}: {
  initialItems: ProgramItem[];
  loadError: string | null;
  event: EventRecord;
  eventId: string;
  adminId: string;
  canManage: boolean;
}) {
  const supabase = createClient();
  const [items, setItems] = useState(initialItems);
  const [location, setLocation] = useState<Location>("beach");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ProgramItem | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(loadError);

  const visibleItems = useMemo(
    () => items.filter((item) => item.location === location)
      .sort((a, b) => a.sort_order - b.sort_order || (a.starts_at ?? "99:99").localeCompare(b.starts_at ?? "99:99")),
    [items, location]
  );

  function startCreate() {
    setEditing(null);
    setForm(emptyForm);
    setError(null);
    setShowForm(true);
  }

  function startEdit(item: ProgramItem) {
    setEditing(item);
    setForm({
      activity: item.activity,
      description: item.description ?? "",
      starts_at: item.starts_at?.slice(0, 5) ?? "",
      ends_at: item.ends_at?.slice(0, 5) ?? "",
      person_in_charge: item.person_in_charge ?? "",
    });
    setError(null);
    setShowForm(true);
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    if (!form.activity.trim()) {
      setError("Enter an activity name.");
      return;
    }
    if (form.starts_at && form.ends_at && form.ends_at < form.starts_at) {
      setError("End time cannot be earlier than start time.");
      return;
    }

    setSaving(true);
    setError(null);
    const payload = {
      event_id: eventId,
      location,
      activity: form.activity.trim(),
      description: form.description.trim() || null,
      starts_at: form.starts_at || null,
      ends_at: form.ends_at || null,
      person_in_charge: form.person_in_charge.trim() || null,
      created_by: adminId,
      sort_order: editing ? editing.sort_order : items.filter((item) => item.location === location).reduce((max, item) => Math.max(max, item.sort_order), -1) + 1,
      updated_at: new Date().toISOString(),
    };

    const result = editing
      ? await supabase.from("program_items").update(payload).eq("id", editing.id).eq("event_id", eventId).select().single()
      : await supabase.from("program_items").insert(payload).select().single();

    setSaving(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    if (editing) setItems((current) => current.map((item) => item.id === editing.id ? result.data as ProgramItem : item));
    else setItems((current) => [...current, result.data as ProgramItem]);
    setShowForm(false);
    setEditing(null);
    setForm(emptyForm);
  }

  async function deleteItem(item: ProgramItem) {
    if (!confirm(`Delete "${item.activity}" from the ${item.location} programme?`)) return;
    const { error: deleteError } = await supabase.from("program_items").delete().eq("id", item.id).eq("event_id", eventId);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    setItems((current) => current.filter((row) => row.id !== item.id));
  }

  async function moveItem(item: ProgramItem, direction: -1 | 1) {
    const current = [...visibleItems];
    const index = current.findIndex((row) => row.id === item.id);
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= current.length) return;

    const reordered = [...current];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
    const updates = reordered.map((row, order) => ({ ...row, sort_order: order }));
    setItems((all) => all.map((row) => updates.find((updated) => updated.id === row.id) ?? row));

    const results = await Promise.all(updates.map((row) =>
      supabase.from("program_items").update({ sort_order: row.sort_order }).eq("id", row.id).eq("event_id", eventId)
    ));
    const failed = results.find((result) => result.error);
    if (failed?.error) {
      setError("Could not save the new order. Refresh the page and try again.");
      const { data } = await supabase.from("program_items").select("*").eq("event_id", eventId).order("sort_order");
      setItems((data as ProgramItem[]) ?? []);
    }
  }

  function downloadPdf(target: Location | "all") {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const locations: Location[] = target === "all" ? ["beach", "apartment"] : [target];
    const date = eventDateLabel(event);
    let pageStarted = false;

    locations.forEach((place) => {
      const rows = items.filter((item) => item.location === place)
        .sort((a, b) => a.sort_order - b.sort_order || (a.starts_at ?? "99:99").localeCompare(b.starts_at ?? "99:99"));
      if (pageStarted) doc.addPage();
      pageStarted = true;

      let y = 22;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(19);
      doc.text("THE REWIND EXPERIENCE", 16, y);
      y += 9;
      doc.setFontSize(15);
      doc.text(locationLabel(place).toUpperCase(), 16, y);
      y += 7;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`${event.name} ${event.year}`, 16, y);
      y += 6;
      if (date) {
        doc.text(date, 16, y);
        y += 7;
      } else {
        y += 2;
      }
      doc.setDrawColor(190, 196, 205);
      doc.line(16, y, 194, y);
      y += 10;

      if (!rows.length) {
        doc.setFontSize(11);
        doc.text("No activities have been added to this programme yet.", 16, y);
        return;
      }

      rows.forEach((row, index) => {
        const start = row.starts_at ? timeLabel(row.starts_at) : "Time TBC";
        const time = row.ends_at ? `${start} to ${timeLabel(row.ends_at)}` : start;
        const description = row.description ?? "";
        const activityLines = doc.splitTextToSize(row.activity, 125);
        const descriptionLines = description ? doc.splitTextToSize(description, 165) : [];
        const height = 12 + activityLines.length * 5 + descriptionLines.length * 4.5 + (row.person_in_charge ? 5 : 0);
        if (y + height > 278) {
          doc.addPage();
          y = 20;
        }

        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.text(time, 16, y);
        doc.setFontSize(11);
        doc.text(activityLines, 55, y);
        y += activityLines.length * 5 + 2;

        if (descriptionLines.length) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9);
          doc.text(descriptionLines, 55, y);
          y += descriptionLines.length * 4.5 + 1;
        }
        if (row.person_in_charge) {
          doc.setFont("helvetica", "italic");
          doc.setFontSize(9);
          doc.text(`In charge: ${row.person_in_charge}`, 55, y);
          y += 5;
        }
        y += 4;
        doc.setDrawColor(230, 232, 236);
        doc.line(16, y, 194, y);
        y += 6;
      });
    });

    const suffix = target === "all" ? "complete-programme" : `${target}-programme`;
    doc.save(`rewind-${event.year}-${suffix}.pdf`);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-navy">Program List</h1>
          <p className="text-sm text-slate-500">{event.name} {event.year}{event.event_date ? ` · ${eventDateLabel(event)}` : ""}</p>
          <p className="text-xs text-slate-400 mt-1">Create and arrange the activities for each part of the event.</p>
        </div>
        {canManage && <button onClick={startCreate} className="btn-primary text-sm py-2 px-4">+ Add Activity</button>}
      </div>

      {error && <div className="rounded-lg bg-red-50 text-red-700 text-sm px-4 py-3">{error}</div>}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button onClick={() => { setLocation("beach"); setShowForm(false); }} className={`rounded-lg px-4 py-2 text-sm font-semibold ${location === "beach" ? "bg-navy text-white" : "bg-slate-100 text-slate-600"}`}>
          Beach ({items.filter((item) => item.location === "beach").length})
        </button>
        <button onClick={() => { setLocation("apartment"); setShowForm(false); }} className={`rounded-lg px-4 py-2 text-sm font-semibold ${location === "apartment" ? "bg-navy text-white" : "bg-slate-100 text-slate-600"}`}>
          Apartment ({items.filter((item) => item.location === "apartment").length})
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <button onClick={() => downloadPdf("beach")} className="btn-secondary text-xs py-2 px-3">Download Beach PDF</button>
        <button onClick={() => downloadPdf("apartment")} className="btn-secondary text-xs py-2 px-3">Download Apartment PDF</button>
        <button onClick={() => downloadPdf("all")} className="btn-primary text-xs py-2 px-3">Download Complete PDF</button>
      </div>

      {showForm && canManage && (
        <form onSubmit={saveItem} className="card space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-navy">{editing ? "Edit Activity" : `Add Activity to ${locationLabel(location)}`}</h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-sm text-slate-500">Close</button>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-1">Activity *</label>
            <input className="input-field" value={form.activity} onChange={(e) => setForm({ ...form, activity: e.target.value })} placeholder="e.g. Arrival and Registration" required />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1">Start Time</label>
              <input type="time" className="input-field" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1">End Time</label>
              <input type="time" className="input-field" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-1">Description</label>
            <textarea className="input-field" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Optional details about this activity" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-1">Person in Charge</label>
            <input className="input-field" value={form.person_in_charge} onChange={(e) => setForm({ ...form, person_in_charge: e.target.value })} placeholder="Optional" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary text-sm py-2 px-4">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary text-sm py-2 px-4">{saving ? "Saving..." : editing ? "Save Changes" : "Add Activity"}</button>
          </div>
        </form>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-navy">{locationLabel(location)}</h2>
          <span className="text-xs text-slate-400">{visibleItems.length} activities</span>
        </div>
        {visibleItems.length === 0 ? (
          <div className="card text-center py-10">
            <p className="font-medium text-slate-600">No activities added yet</p>
            <p className="text-sm text-slate-400 mt-1">Start building this programme by adding the first activity.</p>
            {canManage && <button onClick={startCreate} className="btn-primary text-sm py-2 px-4 mt-4">+ Add First Activity</button>}
          </div>
        ) : (
          visibleItems.map((item, index) => (
            <article key={item.id} className="card">
              <div className="flex gap-3">
                <div className="w-10 shrink-0 text-center">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-navy">{index + 1}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1">
                    <h3 className="font-semibold text-navy break-words">{item.activity}</h3>
                    <span className="text-xs font-semibold text-blue whitespace-nowrap">{item.starts_at ? timeLabel(item.starts_at) : "Time TBC"}{item.ends_at ? ` to ${timeLabel(item.ends_at)}` : ""}</span>
                  </div>
                  {item.description && <p className="text-sm text-slate-500 mt-2 whitespace-pre-wrap">{item.description}</p>}
                  {item.person_in_charge && <p className="text-xs text-slate-400 mt-2">Person in charge: {item.person_in_charge}</p>}
                  {canManage && <div className="flex flex-wrap items-center gap-3 mt-3 pt-3 border-t border-slate-100">
                    <button disabled={index === 0} onClick={() => moveItem(item, -1)} className="text-xs font-semibold text-slate-600 disabled:opacity-30">Move up</button>
                    <button disabled={index === visibleItems.length - 1} onClick={() => moveItem(item, 1)} className="text-xs font-semibold text-slate-600 disabled:opacity-30">Move down</button>
                    <button onClick={() => startEdit(item)} className="text-xs font-semibold text-blue">Edit</button>
                    <button onClick={() => deleteItem(item)} className="text-xs font-semibold text-red-600">Delete</button>
                  </div>}
                </div>
              </div>
            </article>
          ))
        )}
      </section>
      <p className="text-xs text-slate-400">Changes are saved to the active event. PDF downloads always use the latest saved programme.</p>
    </div>
  );
}
