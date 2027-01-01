"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Modal } from "@/components/Modal";
import { useTimer } from "@/components/TimerProvider";

type Counts = { tasks: number; files: number; leads: number; timeEntries: number };

// Archive/restore and permanent delete for a project.
export function ProjectActions({
  project,
  counts,
}: {
  project: { id: string; name: string; archived_at: string | null };
  counts: Counts;
}) {
  const supabase = createClient();
  const router = useRouter();
  const { running, stop, refresh } = useTimer();
  const [busy, setBusy] = useState<"archive" | "delete" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const archived = project.archived_at !== null;

  async function setArchived(next: boolean) {
    setBusy("archive");
    const { error } = await supabase
      .from("projects")
      .update({ archived_at: next ? new Date().toISOString() : null })
      .eq("id", project.id);
    if (error) {
      setBusy(null);
      alert(error.message);
      return;
    }
    // Don't leave your own timer ticking on a project that is put away.
    if (next && running?.project_id === project.id) await stop();
    setBusy(null);
    setConfirming(false);
    router.refresh();
  }

  async function del() {
    setBusy("delete");
    const { data: paths, error } = await supabase.rpc("delete_project", {
      p_project_id: project.id,
    });
    if (error) {
      setBusy(null);
      alert(error.message);
      return;
    }
    if (paths?.length) {
      const { error: storageError } = await supabase.storage.from("project-files").remove(paths);
      if (storageError) {
        alert(`Projektet är raderat, men filerna kunde inte tas bort ur lagringen: ${storageError.message}`);
      }
    }
    if (running?.project_id === project.id) await refresh();
    router.replace(archived ? "/admin/projects?tab=archived" : "/admin/projects");
    router.refresh();
  }

  const lost = [
    count(counts.tasks, "uppgift", "uppgifter"),
    count(counts.timeEntries, "tidspass", "tidspass"),
    count(counts.leads, "lead", "leads"),
    count(counts.files, "fil", "filer"),
  ].filter(Boolean);

  const quiet =
    "inline-flex items-center gap-1.5 rounded-btn px-2.5 py-1.5 text-[var(--muted)] transition-colors disabled:opacity-50";

  return (
    <div className="flex items-center gap-1">
      <button
        onClick={() => setArchived(!archived)}
        disabled={busy !== null}
        className={`${quiet} hover:bg-white/5 hover:text-white`}
      >
        {archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
        {archived ? "Återställ" : "Arkivera"}
      </button>
      <button
        onClick={() => setConfirming(true)}
        disabled={busy !== null}
        className={`${quiet} hover:bg-rose-400/5 hover:text-rose-300`}
      >
        <Trash2 size={14} />
        Radera
      </button>

      <Modal open={confirming} onClose={() => busy === null && setConfirming(false)}>
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-project-title"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md glass rounded-modal p-6 space-y-4"
        >
          <h3 id="delete-project-title" className="font-heading text-lg font-semibold break-words">
            Radera {project.name}?
          </h3>
          <div className="space-y-2 text-sm text-[var(--muted)] leading-relaxed">
            <p>
              Projektet raderas permanent
              {lost.length > 0 && (
                <>
                  {" "}
                  tillsammans med <span className="text-white">{joinSv(lost)}</span>
                </>
              )}
              , liksom projektets supermind-trådar. Det går inte att ångra.
            </p>
            <p>Fakturor, ekonomi, möten och dokument finns kvar men tappar kopplingen till projektet.</p>
            {!archived && <p>Vill du bara få undan projektet kan du arkivera det i stället.</p>}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              autoFocus
              onClick={() => setConfirming(false)}
              disabled={busy !== null}
              className="rounded-btn px-3 py-2 text-sm text-[var(--muted)] disabled:opacity-50"
            >
              Avbryt
            </button>
            {!archived && (
              <button
                onClick={() => setArchived(true)}
                disabled={busy !== null}
                className="rounded-btn border border-white/10 hover:bg-white/5 px-3 py-2 text-sm disabled:opacity-50"
              >
                {busy === "archive" ? "Arkiverar…" : "Arkivera"}
              </button>
            )}
            <button
              onClick={del}
              disabled={busy !== null}
              className="rounded-btn bg-rose-500 hover:bg-rose-400 text-fixed-white px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {busy === "delete" ? "Raderar…" : "Radera permanent"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function count(n: number, one: string, many: string) {
  return n > 0 ? `${n} ${n === 1 ? one : many}` : "";
}

function joinSv(parts: string[]) {
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} och ${parts.at(-1)}`;
}
