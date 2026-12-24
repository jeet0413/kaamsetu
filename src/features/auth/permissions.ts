import type { Role } from "@/lib/i18n/en-IN";

/** Mirrors the database policies so screens only offer what will succeed. The database still decides. */
export const canEditCustomers = (role: Role) => role === "owner" || role === "manager";
export const canManageTeam = (role: Role) => role === "owner";
export const canSeeInvoices = (role: Role) => role !== "technician";
export const canEditProducts = canEditCustomers;
export const canManageJobs = canEditCustomers;
export const canBill = canEditCustomers;
export const canReversePayments = canManageTeam;
