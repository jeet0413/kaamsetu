import { Field, Select } from "@/components/ui";
import type { ProductDetail } from "@/server/data";

const WARRANTY_TYPES = [["manufacturer", "Manufacturer warranty"], ["extended", "Extended warranty"], ["service_contract", "Service contract"], ["none", "No warranty"]] as const;

export function ProductFields({ customers, product, customerId }: { customers: readonly (readonly [string, string])[]; product?: ProductDetail; customerId?: string }) {
  return (
    <>
      {product && <input type="hidden" name="id" value={product.id} />}
      <Select label="Customer" name="customerId" options={customers} defaultValue={product?.customerId ?? customerId} required />
      <Field label="Brand" name="brand" defaultValue={product?.brand} required />
      <Field label="Model" name="model" defaultValue={product?.model} required />
      <Field label="Serial number (optional)" name="serial" defaultValue={product?.serial ?? ""} autoCapitalize="characters" />
      <Select label="Did you sell this appliance?" name="soldByBusiness" options={[["yes", "Yes, we sold it"], ["no", "No, we only repair it"]]} defaultValue={product?.soldByBusiness === false ? "no" : "yes"} />
      <Field label="Purchase date (leave empty if unknown)" name="purchaseDate" type="date" defaultValue={product?.purchaseDate ?? ""} />
      <Field label="Invoice number (optional)" name="invoiceNumber" defaultValue={product?.invoiceNumber ?? ""} />
      <Select label="Warranty type" name="warrantyType" options={WARRANTY_TYPES} defaultValue={product?.warrantyType ?? "manufacturer"} />
      <Field label="Warranty months (leave empty if unknown)" name="warrantyMonths" inputMode="numeric" defaultValue={product?.warrantyMonths ?? ""} />
      <Field label="Extra extended months" name="extendedMonths" inputMode="numeric" defaultValue={product?.extendedMonths ?? 0} />
      <label className="flex min-h-12 items-center gap-3 text-sm">
        <input type="checkbox" name="proofOnFile" defaultChecked={product?.proofOnFile} className="size-5" />
        I have seen the purchase invoice or warranty card
      </label>
      <Field label="Warranty notes (optional)" name="notes" defaultValue={product?.notes ?? ""} />
    </>
  );
}
