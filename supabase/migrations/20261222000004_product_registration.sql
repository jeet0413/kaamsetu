-- Repair businesses also register appliances they did not sell, so sale facts may be unknown.
alter table public.products
  add column sold_by_business boolean not null default true,
  add column proof_on_file boolean not null default false,
  add column warranty_notes text check (char_length(warranty_notes) <= 1000);
