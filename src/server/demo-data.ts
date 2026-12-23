/** Entirely fictional sample records, shown only when no database is connected. */
import { todayInIndia } from "@/lib/format";
import type { Branch, Customer, Job, Member, Product } from "./data";

function monthsAgo(months: number, plusDays = 0): string {
  const d = new Date(`${todayInIndia()}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months, d.getUTCDate() + plusDays);
  return d.toISOString().slice(0, 10);
}

export const demoCustomers: Customer[] = [
  { id: "c1", name: "Demo Customer Agarwal", phone: "+91 90000 00001" },
  { id: "c2", name: "Demo Customer Kulkarni", phone: "+91 90000 00002" },
  { id: "c3", name: "Demo Customer Shaikh", phone: "+91 90000 00003" },
];

export const demoJobs = (): Job[] => [
  { id: "j1", reference: "KS-DEMO-001", customer: "Demo Customer Agarwal", complaint: "AC not cooling", status: "scheduled", scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), assignee: "Ravi (demo)" },
  { id: "j2", reference: "KS-DEMO-002", customer: "Demo Customer Kulkarni", complaint: "RO water flow is low", status: "requested", scheduledAt: null, assignee: null },
  { id: "j3", reference: "KS-DEMO-003", customer: "Demo Customer Shaikh", complaint: "Refrigerator making noise", status: "completed", scheduledAt: null, assignee: "Ravi (demo)" },
];

export const demoProducts = (): Product[] => [
  { id: "p1", name: "Sample Split AC 1.5T", customer: "Demo Customer Agarwal", serial: "DEMO-AC-001", purchaseDate: monthsAgo(12, 20), warrantyMonths: 12, extendedMonths: 0, proofOnFile: false },
  { id: "p2", name: "Sample RO Purifier", customer: "Demo Customer Kulkarni", serial: "DEMO-RO-002", purchaseDate: monthsAgo(30), warrantyMonths: 12, extendedMonths: 0, proofOnFile: false },
  { id: "p3", name: "Sample Refrigerator", customer: "Demo Customer Shaikh", serial: "DEMO-FR-003", purchaseDate: monthsAgo(3), warrantyMonths: 12, extendedMonths: 24, proofOnFile: true },
];

export const demoBranches: Branch[] = [{ id: "b1", name: "Pune Main (demo)", city: "Pune", pincode: "411001" }];
export const demoTeam: Member[] = [
  { id: "u1", name: "Priya (demo)", role: "owner", active: true },
  { id: "u2", name: "Ravi (demo)", role: "technician", active: true },
];
