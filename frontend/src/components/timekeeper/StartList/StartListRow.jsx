import { memo } from 'react';
import { Badge, IconButton, Tooltip } from '../../ms/index.js';
import BibNumber from '../BibNumber/BibNumber.jsx';
import OfflineBadge from '../OfflineBadge/OfflineBadge.jsx';
import { isExcluded } from '../startListHelpers.js';
import RaceFlag, { flagOf } from './RaceFlag.jsx';
import styles from './StartListRow.module.css';

const time = (value) => (value != null ? value.toFixed(2) : '—');

/**
 * Řádek startovní listiny (jen ke čtení). Memoizovaný, aby psaní do opravy
 * jednoho řádku nepřekreslovalo všechny ostatní.
 *
 * Vyřazený ze startky zůstává v Listině vidět – jen tady se dá vrátit.
 * Přeškrtnuté jméno, štítek „vyřazen“ a stav řádku (data-state="muted") ho
 * odliší od závodníků, kteří na startovce opravdu jsou.
 */
const StartListRow = memo(function StartListRow({ entry, onEdit, onToggleExcluded }) {
  const flag = flagOf(entry);
  const excluded = isExcluded(entry);
  const racerName = `${entry.racer_surname} ${entry.racer_name}`;

  return (
    <tr
      data-state={excluded ? 'muted' : undefined}
      className={excluded ? styles.excludedRow : undefined}
    >
      <td data-numeric>{entry.start_number || '—'}</td>
      <td>
        <BibNumber
          number={entry.race_number_actual}
          setColor={entry.set_color}
          code={entry.race_number_display}
          className={styles.bib}
        />
      </td>
      {/* Kategorie se neopakuje – řádek je v části své kategorie */}
      <td>
        <span className={styles.nameRow}>
          <span className={excluded ? styles.excludedName : styles.name}>{racerName}</span>
          <OfflineBadge entry={entry} />
          {excluded && (
            <span title="Nedorazil, mimo startovku i výsledky">
              <Badge tone="navy" size="sm">
                vyřazen
              </Badge>
            </span>
          )}
        </span>
      </td>
      <td className={styles.club}>{entry.club_name}</td>
      <td data-numeric className={styles.year}>
        {entry.racer_year}
      </td>
      <td data-numeric data-align="end">
        {flag ? '—' : time(entry.time1)}
      </td>
      <td data-numeric data-align="end">
        {flag ? '—' : time(entry.time2)}
      </td>
      <td data-numeric data-align="end">
        {flag ? <RaceFlag flag={flag} /> : time(entry.time_sum)}
      </td>
      <td>
        <span className={styles.actions}>
          {/* Vyřazení je vratné, proto bez potvrzovacího dialogu – za závodu
              se klikne rychle a omyl se opraví tlačítkem Vrátit. */}
          <Tooltip text={excluded ? 'Vrátit na listinu' : 'Vyřadit, půjde vrátit'} placement="top">
            <IconButton
              variant="quiet"
              className={excluded ? styles.restore : styles.action}
              icon={excluded ? 'undo' : 'user-minus'}
              label={`${excluded ? 'Vrátit' : 'Vyřadit'} ${racerName}`}
              onClick={() => onToggleExcluded(entry)}
            />
          </Tooltip>
          <Tooltip text="Upravit nebo odebrat" placement="top">
            <IconButton
              variant="quiet"
              className={styles.action}
              icon="pencil"
              label={`Upravit ${racerName}`}
              onClick={() => onEdit(entry)}
            />
          </Tooltip>
        </span>
      </td>
    </tr>
  );
});

export default StartListRow;
