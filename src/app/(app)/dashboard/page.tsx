import Link from "next/link";
import { Card, Empty, List, PageTitle } from "@/components/ui";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { dashboardCounts, listJobs } from "@/server/data";

export default async function DashboardPage() {
  const context = await getContext();
  const [counts, jobs] = await Promise.all([dashboardCounts(context), listJobs(context)]);
  const tiles = [
    ["Open jobs", counts.openJobs, "/jobs"],
    ["Awaiting invoice", counts.completedJobs, "/jobs"],
    ["Customers", counts.customers, "/customers"],
    ["Products", counts.products, "/products"],
  ] as const;
  return (
    <>
      <PageTitle>Dashboard</PageTitle>
      <div className="grid grid-cols-2 gap-3">
        {tiles.map(([label, value, href]) => (
          <Link key={label} href={href}>
            <Card>
              <p className="text-3xl font-bold">{value}</p>
              <p className="text-sm text-slate-600">{label}</p>
            </Card>
          </Link>
        ))}
      </div>
      <h2 className="mt-6 mb-2 text-lg font-semibold">Recent jobs</h2>
      {jobs.length === 0 ? (
        <Empty>No jobs yet.</Empty>
      ) : (
        <List>
          {jobs.slice(0, 5).map((job) => (
            <li key={job.id} className="p-3">
              <p className="font-medium">{job.customer}</p>
              <p className="text-sm text-slate-600">{job.complaint}</p>
              <p className="text-xs text-slate-500">{job.reference} · {messages.status[job.status]}</p>
            </li>
          ))}
        </List>
      )}
    </>
  );
}
