/** Interface strings shared across screens. Add sibling files (hi-IN, mr-IN) with the same keys. */
export const messages = {
  nav: { dashboard: "Home", jobs: "Jobs", customers: "Customers", products: "Products", invoices: "Invoices", settings: "Settings" },
  status: {
    requested: "Requested", scheduled: "Scheduled", en_route: "En route", arrived: "Arrived", in_progress: "In progress",
    completed: "Completed", invoiced: "Invoiced", paid: "Paid", cancelled: "Cancelled",
  },
  roles: { owner: "Owner", manager: "Manager", technician: "Technician", viewer: "Viewer" },
  demoBanner: "DEMO DATA — sample records only. Nothing is saved.",
  warrantyDisclaimer:
    "Dates alone do not decide coverage. Manufacturer approval and warranty conditions apply. KaamSetu does not guarantee a free repair.",
} as const;

export type JobStatus = keyof typeof messages.status;
export type Role = keyof typeof messages.roles;
