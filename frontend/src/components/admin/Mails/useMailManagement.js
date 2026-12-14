import { useCallback, useEffect, useState } from 'react';
import { AdminAPI } from '../../../config/api.js';
import { emptyMail, mailContent } from './mails.js';
import { countRecipients, parseEmails, recipientsDative, skippedNote } from './recipients.js';

const URL = '/api/admin/mails';

/** Hláška po odeslání vybraným příjemcům. */
const sentMessage = (mail, skipped) => {
  const notes = [
    mail.status === 'dry_run'
      ? 'Odeslání proběhlo nanečisto, e-mail neodešel.'
      : `E-mail odeslán ${recipientsDative(mail.recipients.length - mail.refused.length)}.`,
    mail.refused.length > 0 && `Server odmítl tyto adresy: ${mail.refused.join(', ')}.`,
    skipped > 0 && skippedNote(skipped),
  ].filter(Boolean);
  const type =
    mail.refused.length > 0
      ? 'warning'
      : mail.status === 'dry_run' || skipped > 0
        ? 'info'
        : 'success';
  return { type, text: notes.join(' ') };
};

/**
 * Data a akce hromadných e-mailů: rozepsaný e-mail, zkušební odeslání,
 * odeslání vybraným příjemcům a historie.
 * @param {{confirm: Function, adminEmail: string}} options - confirm z useConfirm,
 *   adminEmail = předvyplněná adresa pro zkušební e-mail i pro odpovědi
 */
export function useMailManagement({ confirm, adminEmail }) {
  // null = ještě nenačteno (nebo se to nepovedlo)
  const [overview, setOverview] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [groups, setGroups] = useState([]);
  const [form, setForm] = useState(() => emptyMail({ replyTo: adminEmail, email: adminEmail }));
  // 'test' | 'contacts' | null – co se právě odesílá
  const [sending, setSending] = useState(null);
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    try {
      const [nextContacts, nextGroups, nextOverview] = await Promise.all([
        AdminAPI.get('/api/admin/contacts'),
        AdminAPI.get('/api/admin/contact-groups'),
        AdminAPI.get(URL),
      ]);
      setContacts(nextContacts);
      // Mezitím smazaný kontakt by ve výběru zůstal neviditelně.
      setForm((current) => ({
        ...current,
        contactIds: current.contactIds.filter((id) => nextContacts.some((c) => c.id === id)),
      }));
      setGroups(nextGroups);
      setOverview(nextOverview);
    } catch (err) {
      setMessage({ type: 'danger', text: err.message });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /** @returns {Promise<object|null>} právě odeslaný e-mail, null při chybě */
  const send = async (what, endpoint, payload) => {
    setSending(what);
    setMessage(null);
    try {
      const next = await AdminAPI.post(endpoint, payload);
      setOverview(next);
      return next.mails[0];
    } catch (err) {
      // I neúspěšný pokus je v historii. Načíst dřív, než se ukáže hláška – tu by chyba přepsala.
      await load();
      setMessage({ type: 'danger', text: err.message });
      return null;
    } finally {
      setSending(null);
    }
  };

  const sendTest = async (event) => {
    event.preventDefault();
    const email = form.email.trim();
    const mail = await send('test', `${URL}/test`, { ...mailContent(form), email });
    if (!mail) return;
    setMessage(
      mail.status === 'dry_run'
        ? { type: 'info', text: 'Zkouška proběhla nanečisto, e-mail neodešel' }
        : { type: 'success', text: `Zkušební e-mail odeslán na ${email}` },
    );
  };

  const sendToContacts = async () => {
    const content = mailContent(form);
    const { selected, remaining } = countRecipients(contacts, form, overview);
    const skipped = selected - remaining;
    const confirmed = await confirm({
      title: `Odeslat e-mail ${recipientsDative(remaining)}?`,
      message: [
        `„${content.subject}“. Odeslaný e-mail nejde vzít zpět.`,
        skipped > 0 && skippedNote(skipped),
      ]
        .filter(Boolean)
        .join(' '),
      confirmLabel: 'Odeslat e-mail',
      icon: 'mail',
      // Enter ze zvyku nesmí rozeslat e-mail všem klubům.
      danger: true,
    });
    if (!confirmed) return;
    const mail = await send('contacts', URL, {
      ...content,
      contact_ids: form.contactIds,
      extra_emails: parseEmails(form.extraEmails),
    });
    if (!mail) return;
    setForm(emptyMail(form));
    setMessage(sentMessage(mail, selected - mail.recipients.length));
  };

  /** Text z historie zpátky do formuláře – doslova, jinak by ho už obeslaní dostali znovu. */
  const reuse = (mail) =>
    setForm((current) => ({
      ...current,
      subject: mail.subject,
      body: mail.body,
      replyTo: mail.reply_to || current.replyTo,
    }));

  return {
    overview,
    contacts,
    groups,
    form,
    setForm,
    sending,
    message,
    setMessage,
    sendTest,
    sendToContacts,
    reuse,
  };
}
