import { Field } from "@/components/ui";
import type { CustomerDetail } from "@/server/data";

export function CustomerFields({ customer, phone }: { customer?: CustomerDetail; phone?: string }) {
  return (
    <>
      {customer && <input type="hidden" name="id" value={customer.id} />}
      <Field label="Name" name="name" defaultValue={customer?.name} autoComplete="off" required />
      <Field label="Mobile number" name="phone" type="tel" defaultValue={customer?.phone ?? phone} autoComplete="off" required />
      <Field label="Email (optional)" name="email" type="email" defaultValue={customer?.email ?? ""} autoComplete="off" />
      <Field label="Address (optional)" name="address" defaultValue={customer?.address ?? ""} />
      <Field label="PIN code (optional)" name="pincode" inputMode="numeric" maxLength={6} defaultValue={customer?.pincode ?? ""} />
    </>
  );
}
