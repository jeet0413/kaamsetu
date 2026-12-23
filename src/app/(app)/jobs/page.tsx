import Link from "next/link";
import { Empty, List, PageTitle } from "@/components/ui";
import { canManageJobs } from "@/features/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { listJobs } from "@/server/data";

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const view = (await searchParams).view === "closed" ? "closed" : "open";
  const context = await getContext();
  const jobs = await listJobs(context, undefined, view);
  const tab = (key: string, label: string) => (
    <Link href={`/jobs?view=${key}`} aria-current={view === key ? "page" : undefined}
      className={`flex min-h-11 flex-1 items-center justify-center rounded-lg text-sm font-semibold ${view === key ? "bg-teal-700 text-white" : "border border-slate-300 bg-white"}`}>
      {label}
    </Link>
  );
  return (
    <>
      <PageTitle note={context.role === "technician" ? "Jobs assigned to you." : undefined}>Jobs</PageTitle>
      {canManageJobs(context.role) && (
        <Link href="/jobs/new" className="mb-3 flex min-h-12 items-center justify-center rounded-lg bg-teal-700 font-semibold text-white">New job</Link>
      )}
      <div className="mb-3 flex gap-2">{tab("open", "Open")}{tab("closed", "Closed")}</div>
      {jobs.length === 0 ? <Empty>{view === "open" ? "No open jobs." : "No closed jobs."}</Empty> : (
        <List>
          {jobs.map((job) => (
            <li key={job.id}>
              <Link href={`/jobs/${job.id}`} className="block p-3">
                <p className="font-medium">{job.reference} · {messages.status[job.status]}</p>
                <p className="text-sm">{job.customer}</p>
                <p className="text-sm text-slate-600">{job.complaint}</p>
                {(job.scheduledAt || job.assignee) && (
                  <p className="text-xs text-slate-500">{[job.scheduledAt && formatDateTime(job.scheduledAt), job.assignee].filter(Boolean).join(" · ")}</p>
                )}
              </Link>
            </li>
          ))}
        </List>
      )}
    </>
  );
}
