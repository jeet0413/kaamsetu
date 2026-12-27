/**
 * Every business-started message is one of these fixed templates. The text below is what must be submitted to Meta
 * for approval (see docs/whatsapp-templates.md), with {{1}}, {{2}} as the variables. Nothing here is "approved" until
 * Meta says so for the sending number.
 */
export const TEMPLATES = {
  appointment_scheduled: {
    text: "Hello {{1}}, your service visit {{2}} is booked for {{3}}. Reply STOP to stop messages.",
    example: ["Mr Agarwal", "KS-20261227-001", "28/12/2026, 10:30 am"],
  },
  job_completed: {
    text: "Hello {{1}}, your service job {{2}} is complete. Thank you for choosing {{3}}. Reply STOP to stop messages.",
    example: ["Mr Agarwal", "KS-20261227-001", "Cool Care"],
  },
  invoice_ready: {
    text: "Hello {{1}}, invoice {{2}} from {{3}} is ready. Amount due: Rs {{4}}. Please pay by UPI to {{5}} and share the payment reference. Reply STOP to stop messages.",
    example: ["Mr Agarwal", "INV/2627/00001", "Cool Care", "1,180.00", "coolcare@bank"],
  },
  invoice_ready_no_upi: {
    text: "Hello {{1}}, invoice {{2}} from {{3}} is ready. Amount due: Rs {{4}}. Please pay {{3}} directly. Reply STOP to stop messages.",
    example: ["Mr Agarwal", "INV/2627/00001", "Cool Care", "1,180.00"],
  },
  payment_reminder: {
    text: "Reminder from {{1}}: invoice {{2}} still has Rs {{3}} due. Please pay at your earliest. Ignore this if you have already paid. Reply STOP to stop messages.",
    example: ["Cool Care", "INV/2627/00001", "600.00"],
  },
  amc_visit_reminder: {
    text: "Hello {{1}}, the maintenance visit for your {{2}} is due on {{3}}. Reply to this message to choose a time. Reply STOP to stop messages.",
    example: ["Mr Agarwal", "Voltas 183V", "02/07/2028"],
  },
  amc_expiry_reminder: {
    text: "Hello {{1}}, your maintenance plan for {{2}} ends on {{3}}. Reply to this message to renew. Reply STOP to stop messages.",
    example: ["Mr Agarwal", "Voltas 183V", "31/12/2028"],
  },
  warranty_expiry_reminder: {
    text: "Hello {{1}}, the warranty period of your {{2}} ends on {{3}}. Reply to this message to ask about a maintenance plan. Reply STOP to stop messages.",
    example: ["Mr Agarwal", "Voltas 183V", "14/03/2027"],
  },
} as const;
export type TemplateCode = keyof typeof TEMPLATES;

/** Free-form replies. WhatsApp allows these only inside the 24 hour window after the customer's own message. */
export const REPLIES = {
  reply_opt_in_ack: "You will now get service updates from this business on WhatsApp. Reply STOP at any time to stop.",
  reply_opt_out_ack: "You will not get any more messages from this business. Reply SUBSCRIBE if you change your mind.",
  reply_unknown_number: "We could not find this number in the business's records, so nothing was changed. Please ask the business to add you.",
} as const;
export type ReplyCode = keyof typeof REPLIES;

/** WhatsApp rejects variables with new lines, tabs or more than 4 spaces in a row. */
export function cleanVariable(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 120);
}

export function renderTemplate(code: TemplateCode, values: readonly string[]): { body: string; params: string[] } {
  const text: string = TEMPLATES[code].text;
  const slots = [...new Set([...text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  if (values.length !== slots.length) throw new Error(`Template ${code} needs ${slots.length} values, got ${values.length}`);
  const params = values.map(cleanVariable);
  if (params.some((p) => p === "")) throw new Error(`Template ${code} has an empty value`);
  return { body: text.replace(/\{\{(\d+)\}\}/g, (_, n: string) => params[Number(n) - 1]!), params };
}

/** The name submitted to Meta. */
export const metaTemplateName = (code: TemplateCode) => `kaamsetu_${code}`;
