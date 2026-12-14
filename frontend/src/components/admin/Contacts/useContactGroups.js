import { useCallback, useEffect, useState } from 'react';
import { AdminAPI } from '../../../config/api.js';

const URL = '/api/admin/contact-groups';

/**
 * Skupiny kontaktů: načtení, dialog nové / upravované skupiny a smazání.
 * @param {{confirm: Function, contacts: object[], setMessage: Function}} options
 *   contacts = načtené kontakty; po jejich změně se skupiny načtou znovu
 *   (smazaný kontakt ze skupin vypadne)
 */
export function useContactGroups({ confirm, contacts, setMessage }) {
  const [groups, setGroups] = useState([]);
  const [saving, setSaving] = useState(false);
  // null = zavřeno, { group: null } = nová skupina, { group } = úprava; error = chyba uložení
  const [dialog, setDialog] = useState(null);

  const run = useCallback(
    async (request, successText) => {
      try {
        setGroups(await request());
        if (successText) setMessage({ type: 'success', text: successText });
      } catch (err) {
        setMessage({ type: 'danger', text: err.message });
      }
    },
    [setMessage],
  );

  useEffect(() => {
    run(() => AdminAPI.get(URL));
  }, [run, contacts]);

  const save = async (payload) => {
    const { group } = dialog;
    setSaving(true);
    try {
      setGroups(
        await (group ? AdminAPI.put(`${URL}/${group.id}`, payload) : AdminAPI.post(URL, payload)),
      );
      setDialog(null);
      setMessage({ type: 'success', text: 'Skupina uložena' });
    } catch (err) {
      // Do dialogu: hlášku na stránce by překryl.
      setDialog({ group, error: err.message });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (group) => {
    const confirmed = await confirm({
      title: `Smazat skupinu ${group.name}?`,
      message: 'Kontakty ve skupině zůstanou.',
      confirmLabel: 'Smazat skupinu',
      danger: true,
      icon: 'trash',
    });
    if (confirmed) await run(() => AdminAPI.delete(`${URL}/${group.id}`), 'Skupina smazána');
  };

  return {
    groups,
    saving,
    dialog,
    openCreate: () => setDialog({ group: null }),
    openEdit: (group) => setDialog({ group }),
    close: () => setDialog(null),
    save,
    remove,
  };
}
