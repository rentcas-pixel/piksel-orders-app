import { emailDb } from '@/lib/email/email-supabase';
import { EmailService } from '@/lib/email/email-service';
import { fetchRecentInboxEmails } from '@/lib/email/imap-client';

/** Reuse IMAP parsing, but only import website inquiries; do not analyze unrelated mail. */
export async function syncInboxInquiries(since: string) {
  const known = await EmailService.getKnownUids('INBOX');
  const messages = await fetchRecentInboxEmails(known);
  const eligible = messages.filter(m => /^Nauja media plano užklausa/i.test(m.subject || '') && m.receivedAt.getTime() >= Date.parse(since)).slice(0, 50);
  if (!eligible.length) return { imported: 0 };
  const { data, error } = await emailDb.from('processed_emails').upsert(eligible.map(m => ({
    imap_uid: m.uid, folder: 'INBOX', message_id: m.messageId,
    subject: m.subject, from_address: m.fromAddress, from_name: m.fromName,
    received_at: m.receivedAt.toISOString(), body_text: m.bodyText, body_html: m.bodyHtml,
    attachments: m.attachments, category: 'needs_reply', summary: 'Nauja media plano užklausa',
    recommended_action: 'Peržiūrėti planą Play Inbox', draft_status: 'none',
  })), { onConflict: 'folder,imap_uid', ignoreDuplicates: true }).select('id');
  if (error) throw new Error(error.message);
  return { imported: data?.length || 0 };
}
