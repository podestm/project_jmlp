// Čisté funkce importu přihlášek z CSV (texty náhledu a výsledku).
import { czechPlural } from '../../../utils/races.js';

const racersCount = (count) =>
  `${count} ${czechPlural(count, ['závodníka', 'závodníky', 'závodníků'])}`;

/** Titulek dotazu: „Přihlásit 12 závodníků k závodu JMLP2026-02?“ */
export const importTitle = (result, race) =>
  `Přihlásit ${racersCount(result.registered.length)} k závodu${race?.race_nr ? ` ${race.race_nr}` : ''}?`;

/** Hláška po importu, nebo když není koho přihlásit. */
export const importMessage = (result) => {
  const { registered, already_registered: already, rejected } = result;
  const title =
    registered.length > 0
      ? `Přihlášeno ${racersCount(registered.length)}`
      : 'Ze souboru není koho přihlásit';
  const type = rejected.length > 0 || registered.length === 0 ? 'warning' : 'success';
  return { type, title, already: already.length, rejected };
};
