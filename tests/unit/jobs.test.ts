import { describe, expect, it } from "vitest";
import { canCancelJob, canScheduleJob, nextStep } from "@/features/jobs/status";
import { jobSchema, scheduleSchema } from "@/features/jobs/validation";
import { formatDateTime, istToIso } from "@/lib/format";

const id = "3f1c2a52-6a2b-4a39-9d57-2c6a4d3f8b10";

describe("Indian date and time", () => {
  it("reads form times as IST", () => {
    expect(istToIso("2026-12-24T10:30")).toBe("2026-12-24T05:00:00.000Z");
    expect(formatDateTime("2026-12-24T05:00:00.000Z")).toBe("24/12/2026, 10:30 am");
  });
  it("rejects impossible values", () => {
    for (const bad of ["2026-02-31T10:00", "2026-12-24T25:00", "2026-12-24", ""]) expect(istToIso(bad)).toBeNull();
  });
});

describe("job rules in the interface", () => {
  it("shows a technician only the next step of their own job", () => {
    const job = { status: "scheduled" as const, assignedTo: "u1" };
    expect(nextStep(job, "technician", "u1")?.status).toBe("en_route");
    expect(nextStep(job, "technician", "u2")).toBeNull();
    expect(nextStep(job, "viewer", "u1")).toBeNull();
    expect(nextStep({ status: "requested", assignedTo: null }, "owner", "u1")).toBeNull();
  });
  it("limits scheduling and cancelling to managers and to open jobs", () => {
    expect(canScheduleJob("manager", "requested")).toBe(true);
    expect(canScheduleJob("manager", "arrived")).toBe(false);
    expect(canCancelJob("technician", "scheduled")).toBe(false);
    expect(canCancelJob("owner", "completed")).toBe(false);
  });
});

describe("job forms", () => {
  it("accepts a job without an appliance or preferred time", () => {
    const job = jobSchema.parse({ customerId: id, productId: "", complaint: "AC not cooling" });
    expect(job.preferredAt).toBeNull();
  });
  it("rejects a blank problem and a bad schedule", () => {
    expect(jobSchema.safeParse({ customerId: id, productId: "", complaint: "x" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ jobId: id, assignedTo: id, scheduledAt: "tomorrow" }).success).toBe(false);
  });
});
