import { Empty, List, PageTitle } from "@/components/ui";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { listJobs, PAGE_SIZE } from "@/server/data";

export default async function JobsPage() {
  const jobs = await listJobs(await getContext());
  return (
    <>
      <PageTitle note={`Read-only for now; creating and scheduling jobs is milestone 3. Shows up to ${PAGE_SIZE}.`}>Jobs</PageTitle>
      {jobs.length === 0 ? <Empty>No jobs yet.</Empty> : (
        <List>
          {jobs.map((job) => (
            <li key={job.id} className="p-3">
              <p className="font-medium">{job.reference} · {messages.status[job.status]}</p>
              <p className="text-sm">{job.customer}</p>
              <p className="text-sm text-slate-600">{job.complaint}</p>
            </li>
          ))}
        </List>
      )}
    </>
  );
}
