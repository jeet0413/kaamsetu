import type { JobStatus, Role } from "@/lib/i18n/en-IN";

export const OPEN_STATUSES: JobStatus[] = ["requested", "scheduled", "en_route", "arrived", "in_progress"];
export const CLOSED_STATUSES: JobStatus[] = ["completed", "invoiced", "paid", "cancelled"];

const STEPS: Partial<Record<JobStatus, { status: JobStatus; label: string }>> = {
  scheduled: { status: "en_route", label: "Start travelling" },
  en_route: { status: "arrived", label: "I have arrived" },
  arrived: { status: "in_progress", label: "Start work" },
  in_progress: { status: "completed", label: "Mark work completed" },
};

const isManager = (role: Role) => role === "owner" || role === "manager";

/** The next button to show. Mirrors set_job_status; the database still decides. */
export function nextStep(job: { status: JobStatus; assignedTo: string | null }, role: Role, userId: string) {
  const step = STEPS[job.status];
  if (!step) return null;
  if (isManager(role)) return step;
  return role === "technician" && job.assignedTo === userId ? step : null;
}

export const canCancelJob = (role: Role, status: JobStatus) => isManager(role) && OPEN_STATUSES.includes(status);
export const canScheduleJob = (role: Role, status: JobStatus) => isManager(role) && (status === "requested" || status === "scheduled");
