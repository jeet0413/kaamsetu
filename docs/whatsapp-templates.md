# WhatsApp message templates

Generated from `src/features/messaging/templates.ts`. Submit each template in Meta WhatsApp Manager under **Utility** category, language **English** (`en`), with the sample values shown. Nothing here is approved until Meta approves it for the sending number. Until then the app uses the labelled simulator and no real message is sent.

Rules we follow: every template ends with a STOP instruction; variables are plain text without line breaks; templates are only sent to customers with recorded consent (see decision 3 and 5 in technical-decisions.md).

## kaamsetu_appointment_scheduled

- App code: `appointment_scheduled`
- Body:

  > Hello {{1}}, your service visit {{2}} is booked for {{3}}. Reply STOP to stop messages.

- Sample values: {{1}} = Mr Agarwal; {{2}} = KS-20261227-001; {{3}} = 28/12/2026, 10:30 am

## kaamsetu_job_completed

- App code: `job_completed`
- Body:

  > Hello {{1}}, your service job {{2}} is complete. Thank you for choosing {{3}}. Reply STOP to stop messages.

- Sample values: {{1}} = Mr Agarwal; {{2}} = KS-20261227-001; {{3}} = Cool Care

## kaamsetu_invoice_ready

- App code: `invoice_ready`
- Body:

  > Hello {{1}}, invoice {{2}} from {{3}} is ready. Amount due: Rs {{4}}. Please pay by UPI to {{5}} and share the payment reference. Reply STOP to stop messages.

- Sample values: {{1}} = Mr Agarwal; {{2}} = INV/2627/00001; {{3}} = Cool Care; {{4}} = 1,180.00; {{5}} = coolcare@bank

## kaamsetu_invoice_ready_no_upi

- App code: `invoice_ready_no_upi`
- Body:

  > Hello {{1}}, invoice {{2}} from {{3}} is ready. Amount due: Rs {{4}}. Please pay {{3}} directly. Reply STOP to stop messages.

- Sample values: {{1}} = Mr Agarwal; {{2}} = INV/2627/00001; {{3}} = Cool Care; {{4}} = 1,180.00

## kaamsetu_payment_reminder

- App code: `payment_reminder`
- Body:

  > Reminder from {{1}}: invoice {{2}} still has Rs {{3}} due. Please pay at your earliest. Ignore this if you have already paid. Reply STOP to stop messages.

- Sample values: {{1}} = Cool Care; {{2}} = INV/2627/00001; {{3}} = 600.00

## kaamsetu_amc_visit_reminder

- App code: `amc_visit_reminder`
- Body:

  > Hello {{1}}, the maintenance visit for your {{2}} is due on {{3}}. Reply to this message to choose a time. Reply STOP to stop messages.

- Sample values: {{1}} = Mr Agarwal; {{2}} = Voltas 183V; {{3}} = 02/07/2028

## kaamsetu_amc_expiry_reminder

- App code: `amc_expiry_reminder`
- Body:

  > Hello {{1}}, your maintenance plan for {{2}} ends on {{3}}. Reply to this message to renew. Reply STOP to stop messages.

- Sample values: {{1}} = Mr Agarwal; {{2}} = Voltas 183V; {{3}} = 31/12/2028

## kaamsetu_warranty_expiry_reminder

- App code: `warranty_expiry_reminder`
- Body:

  > Hello {{1}}, the warranty period of your {{2}} ends on {{3}}. Reply to this message to ask about a maintenance plan. Reply STOP to stop messages.

- Sample values: {{1}} = Mr Agarwal; {{2}} = Voltas 183V; {{3}} = 14/03/2027

## Free-form replies (no approval; only inside the 24 hour window)

- `reply_opt_in_ack`: You will now get service updates from this business on WhatsApp. Reply STOP at any time to stop.
- `reply_opt_out_ack`: You will not get any more messages from this business. Reply SUBSCRIBE if you change your mind.
- `reply_unknown_number`: We could not find this number in the business's records, so nothing was changed. Please ask the business to add you.

