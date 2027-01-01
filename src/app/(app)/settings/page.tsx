import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Card, Field, List, PageTitle, Select } from "@/components/ui";
import { canManageTeam } from "@/features/auth/permissions";
import { signOut } from "@/features/auth/actions";
import { saveMessagingSettings } from "@/features/messaging/actions";
import { whatsappNumberId } from "@/features/messaging/dispatch";
import { cloudConfig } from "@/features/messaging/whatsapp";
import { updateBusinessProfile } from "@/features/billing/actions";
import { addBranch } from "@/features/business/actions";
import { inviteStaff, revokeInvitation, updateMember } from "@/features/team/actions";
import { formatDate, todayInIndia } from "@/lib/format";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { getBusinessProfile, listBranches, listInvitations, listTeam } from "@/server/data";

export default async function SettingsPage() {
  const context = await getContext();
  const manage = canManageTeam(context.role);
  const [branches, team, invitations, profile] = await Promise.all([listBranches(context), listTeam(context), manage ? listInvitations(context) : [], manage ? getBusinessProfile(context) : null]);
  const roles = [["technician", messages.roles.technician], ["manager", messages.roles.manager], ["viewer", messages.roles.viewer]] as const;
  return (
    <>
      <PageTitle>Settings</PageTitle>
      {manage && profile && (
        <>
          <h2 className="mb-2 text-lg font-semibold">Business details for invoices</h2>
          <Card>
            <ActionForm action={updateBusinessProfile} submitLabel="Save business details">
              <Field label="Address (printed on invoices)" name="address" defaultValue={profile.address ?? ""} maxLength={300} />
              <Field label="GSTIN (leave empty if not registered)" name="gstin" defaultValue={profile.gstin ?? ""} maxLength={15} autoCapitalize="characters" />
              <Field label="Business phone" name="phone" inputMode="tel" defaultValue={profile.phone ?? ""} />
              <Field label="UPI ID for payment requests" name="upiId" defaultValue={profile.upiId ?? ""} autoCapitalize="none" />
            </ActionForm>
          </Card>
        </>
      )}
      {manage && !context.demo && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">WhatsApp</h2>
          <Card>
            <p className="mb-3 text-sm">
              {cloudConfig() && (await whatsappNumberId(context))
                ? "Connected. Messages go through WhatsApp's Cloud API."
                : "Not connected. Messages are simulated and never reach a real phone. See docs/integration-requirements.md."}
            </p>
            <ActionForm action={saveMessagingSettings} submitLabel="Save WhatsApp number">
              <Field label="WhatsApp phone number ID (from Meta)" name="phoneNumberId" inputMode="numeric" defaultValue={(await whatsappNumberId(context)) ?? ""} />
            </ActionForm>
          </Card>
        </>
      )}
      <h2 className="mt-6 mb-2 text-lg font-semibold">Branches</h2>
      <List>
        {branches.map((b) => (
          <li key={b.id} className="p-3">{b.name}<span className="text-sm text-slate-600"> {[b.city, b.pincode].filter(Boolean).join(" ")}</span></li>
        ))}
      </List>
      {context.role === "owner" && (
        <div className="mt-3">
          <Card>
            <ActionForm action={addBranch} submitLabel="Add branch">
              <Field label="Branch name" name="name" required />
              <Field label="City (optional)" name="city" />
              <Field label="PIN code (optional)" name="pincode" inputMode="numeric" maxLength={6} />
            </ActionForm>
          </Card>
        </div>
      )}
      <h2 className="mt-6 mb-2 text-lg font-semibold">Team</h2>
      <List>
        {team.map((m) => (
          <li key={m.id} className="p-3">
            {m.name}<span className="text-sm text-slate-600"> · {messages.roles[m.role]}{m.active ? "" : " · Access removed"}</span>
            {manage && m.role !== "owner" && (
              <details>
                <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-teal-800">Change {m.name}</summary>
                <ActionForm action={updateMember} submitLabel="Save">
                  <input type="hidden" name="userId" value={m.id} />
                  <Select label="Role" name="role" options={roles} defaultValue={m.role} />
                  <Select label="Access" name="access" options={[["active", "Can sign in"], ["removed", "Removed"]]} defaultValue={m.active ? "active" : "removed"} />
                </ActionForm>
              </details>
            )}
          </li>
        ))}
      </List>
      {manage && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Invite staff</h2>
          <Card>
            <ActionForm action={inviteStaff} submitLabel="Create invitation link">
              <Field label="Their name" name="name" required />
              <Field label="Their email" name="email" type="email" autoComplete="off" required />
              <Select label="Their role" name="role" options={roles} />
              <Select label="Their branch" name="branchId" options={branches.map((b) => [b.id, b.name] as const)} />
            </ActionForm>
          </Card>
          {invitations.length > 0 && (
            <div className="mt-3">
              <List>
                {invitations.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <span>{i.name} · {messages.roles[i.role]}<br />{i.email} · until {formatDate(todayInIndia(new Date(i.expiresAt)))}</span>
                    <form action={revokeInvitation}>
                      <input type="hidden" name="id" value={i.id} />
                      <button className="min-h-11 underline">Cancel invite</button>
                    </form>
                  </li>
                ))}
              </List>
            </div>
          )}
        </>
      )}
      {!context.demo && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Security</h2>
          <Link href="/security" className="flex min-h-12 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800">Two-step sign-in</Link>
        </>
      )}
      {context.role !== "technician" && context.role !== "viewer" && !context.demo && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Download your data</h2>
          <p className="mb-2 text-sm text-slate-600">Spreadsheet files (CSV) that open in Excel or Google Sheets. Customer data downloads and erasure are on each customer&apos;s page.</p>
          <div className="grid gap-2">
            {[["customers", "Customers"], ["invoices", "Invoices"], ["payments", "Payments"]].map(([kind, label]) => (
              <a key={kind} href={`/api/export/${kind}`} className="flex min-h-12 items-center justify-center rounded-lg border border-slate-300 bg-white font-semibold">{label} (CSV)</a>
            ))}
          </div>
        </>
      )}
      {!context.demo && (
        <form action={signOut} className="mt-6">
          <button className="min-h-12 w-full rounded-lg border border-slate-300 bg-white font-semibold">Sign out</button>
        </form>
      )}
    </>
  );
}
