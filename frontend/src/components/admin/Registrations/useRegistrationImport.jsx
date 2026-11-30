import { useState } from 'react';
import { AdminAPI } from '../../../config/api.js';
import { ImportSummary } from './ImportSummary/ImportSummary.jsx';
import { importMessage, importTitle } from './registrationImport.js';

const send = (raceId, file, dryRun) => {
  const formData = new FormData();
  formData.append('file', file);
  return AdminAPI.upload(
    `/api/admin/races/${raceId}/registrations/import?dry_run=${dryRun}`,
    formData,
  );
};

/**
 * Import přihlášek z CSV: server nejdřív spočítá náhled, zapíše se až po potvrzení.
 *
 * @param {{raceId: string, race: object|null, confirm: Function, onImported: Function}} options
 * @returns {{busy: boolean, message: object|null, clearMessage: Function, importFile: Function}}
 *   message: { type, title, body } pro hlášku nad seznamem, null bez hlášky
 */
export const useRegistrationImport = ({ raceId, race, confirm, onImported }) => {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const showResult = (result) => {
    const { type, title, already, rejected } = importMessage(result);
    const hasDetails = already > 0 || rejected.length > 0;
    setMessage({
      type,
      title,
      body: hasDetails ? <ImportSummary already={already} rejected={rejected} /> : null,
    });
  };

  const importFile = async (file) => {
    setBusy(true);
    setMessage(null);
    let writing = false;
    try {
      const preview = await send(raceId, file, true);
      if (preview.registered.length === 0) {
        showResult(preview);
        return;
      }

      const { already, rejected } = importMessage(preview);
      const confirmed = await confirm({
        title: importTitle(preview, race),
        message: <ImportSummary already={already} rejected={rejected} />,
        confirmLabel: 'Přihlásit',
        icon: 'upload',
      });
      if (!confirmed) return;

      writing = true;
      showResult(await send(raceId, file, false));
    } catch (err) {
      console.error('Import přihlášek selhal:', err);
      setMessage({
        type: 'danger',
        // Server zapisuje po jedné přihlášce, před výpadkem mohl část stihnout.
        title: writing
          ? 'Import se nedokončil, část přihlášek už může být zapsaná. Spusťte ho znovu.'
          : 'Přihlášky se nepodařilo importovat.',
        body: err.detail || err.message,
      });
    } finally {
      if (writing) await onImported();
      setBusy(false);
    }
  };

  return { busy, message, clearMessage: () => setMessage(null), importFile };
};
