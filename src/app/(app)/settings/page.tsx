import { ActionForm } from "@/components/action-form";
import { Card, Field, List, PageTitle } from "@/components/ui";
import { signOut } from "@/features/auth/actions";
import { addBranch } from "@/features/business/actions";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { listBranches, listTeam } from "@/server/data";

export default async function SettingsPage() {
  const context = await getContext();
  const [branches, team] = await Promise.all([listBranches(context), listTeam(context)]);
  return (
    <>
      <PageTitle>Settings</PageTitle>
      <h2 className="mb-2 text-lg font-semibold">Branches</h2>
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
          <li key={m.id} className="p-3">{m.name}<span className="text-sm text-slate-600"> · {messages.roles[m.role]}</span></li>
        ))}
      </List>
      <p className="mt-2 text-sm text-slate-600">Inviting staff is milestone 1.</p>
      {!context.demo && (
        <form action={signOut} className="mt-6">
          <button className="min-h-12 w-full rounded-lg border border-slate-300 bg-white font-semibold">Sign out</button>
        </form>
      )}
    </>
  );
}
