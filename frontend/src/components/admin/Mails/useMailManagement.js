import { useCallback, useEffect, useState } from 'react';
import { AdminAPI } from '../../../config/api.js';
import { AUDIENCE_LABELS, emptyMail, mailContent, recipientsDative } from './mails.js';

const URL = '/api/admin/mails';

/**
 * Data a akce hromadných e-mailů: rozepsaný e-mail, zkušební odeslání,
 * odeslání skupině kontaktů a historie.
 * @param {{confirm: Function, adminEmail: string}} options - confirm z useConfirm,
 *   adminEmail = předvyplněná adresa pro zkušební e-mail i pro odpovědi
 */
export function useMailManagement({ confirm, adminEmail }) {
  // null = ještě nenačteno (nebo se to nepovedlo)
  const [overview, setOverview] = useState(null);
  const [form, setForm] = useState(() => emptyMail({ replyTo: adminEmail, email: adminEmail }));
  // 'test' | 'contacts' | null – co se právě odesílá
  const [sending, setSending] = useState(null);
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    try {
      setOverview(await AdminAPI.get(URL));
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
    const { audience } = form;
    const content = mailContent(form);
    const recipients = recipientsDative(overview.audience_counts[audience]);
    const confirmed = await confirm({
      title: `Odeslat e-mail ${recipients}?`,
      message: `„${content.subject}“ · ${AUDIENCE_LABELS[audience]}. Odeslaný e-mail nejde vzít zpět.`,
      confirmLabel: 'Odeslat e-mail',
      icon: 'mail',
      // Enter ze zvyku nesmí rozeslat e-mail všem klubům.
      danger: true,
    });
    if (!confirmed) return;
    const mail = await send('contacts', URL, { ...content, audience });
    if (!mail) return;
    setForm(emptyMail(form));
    if (mail.status === 'dry_run') {
      setMessage({ type: 'info', text: 'Odeslání proběhlo nanečisto, e-mail neodešel' });
    } else if (mail.refused.length > 0) {
      setMessage({
        type: 'warning',
        text: `E-mail odeslán, server odmítl tyto adresy: ${mail.refused.join(', ')}`,
      });
    } else {
      setMessage({ type: 'success', text: `E-mail odeslán ${recipients}` });
    }
  };

  return { overview, form, setForm, sending, message, setMessage, sendTest, sendToContacts };
}
