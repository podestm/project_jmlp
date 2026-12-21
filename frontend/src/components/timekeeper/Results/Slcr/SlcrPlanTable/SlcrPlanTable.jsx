import { Badge, Select, Table, TableScroll } from '../../../../ms/index.js';
import { cx } from '../../../../ms/cx.js';
import { PLAN_ACTIONS, planRow, raceOptions } from '../slcr.js';
import styles from './SlcrPlanTable.module.css';

/**
 * Náhled kroku 2: co se v akci stane u každé kategorie. Zakládané závody
 * ukazují pohlaví a ročníky, které se do evidence
 * pošlou; stav nese text štítku i lišta řádku. Tabulka se posouvá ve svém
 * rámečku (hlavička zůstává nahoře). Se závody akce (`races`) jde ke kategorii
 * vybrat stávající závod ručně.
 */
export default function SlcrPlanTable({ items, races = [], onLink, disabled, className }) {
  const selectable = Boolean(onLink) && races.length > 0;
  // Pohlaví a ročníky zná jen zakládaný závod – bez takového by sloupce byly prázdné.
  const showCategory = items.some((item) => planRow(item).sex || planRow(item).years);
  return (
    <TableScroll label="Náhled závodů v akci" className={cx(styles.scroll, className)}>
      <Table density="compact" stickyHeader caption="Závody v akci po kategoriích">
        <thead>
          <tr>
            <th scope="col">Kategorie</th>
            {showCategory && <th scope="col">Pohlaví</th>}
            {showCategory && <th scope="col">Ročníky</th>}
            <th scope="col">V evidenci</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const row = planRow(item);
            const action = PLAN_ACTIONS[row.action];
            const options = raceOptions(races, row.id, items);
            return (
              <tr key={row.id} data-state={action.state}>
                <td className={styles.name}>{row.name}</td>
                {showCategory && <td>{row.sex || <span className={styles.muted}>–</span>}</td>}
                {showCategory && (
                  <td data-numeric className={styles.years}>
                    {row.years || <span className={styles.muted}>–</span>}
                  </td>
                )}
                <td>
                  <span className={styles.status}>
                    <Badge size="sm" tone={action.tone}>
                      {action.label}
                    </Badge>
                    {selectable && (
                      <Select
                        size="sm"
                        className={styles.select}
                        aria-label={`Závod v evidenci pro ${row.name}`}
                        value={row.slcrRaceId}
                        disabled={disabled}
                        onChange={(event) => onLink(row.id, event.target.value)}
                      >
                        <option value="">
                          {row.action === 'create' ? 'Nový závod' : 'Automaticky'}
                        </option>
                        {options.map((race) => (
                          <option key={race.id} value={String(race.id)}>
                            {[race.name, race.codex].filter(Boolean).join(' · ')}
                          </option>
                        ))}
                      </Select>
                    )}
                    {!selectable && row.slcrName && (
                      <span className={styles.slcrName}>{`jako ${row.slcrName}`}</span>
                    )}
                    {row.reason && <span className={styles.slcrName}>{row.reason}</span>}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </TableScroll>
  );
}
