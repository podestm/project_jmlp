import { Button, ButtonLink, Input, Menu, Select } from '../../ms/index.js';
import { SECOND_RUN_BY_RESULTS, SECOND_RUN_SAME } from '../../../pdf/liza/adapters.js';
import styles from './StartListToolbar.module.css';

/**
 * Akce nad startovní listinou: hledání a kategorie, nabídky Listina
 * (generování, smazání) a Tisk, přechod na zadávání časů. Prázdná listina
 * nabízí jen generování.
 */
export default function StartListToolbar({
  hasEntries,
  categories,
  filter,
  onFilterChange,
  setup,
  print,
  onClear,
}) {
  const { pdf, printStartList, printClubList } = print;
  const generateLabel = setup.open ? 'Zrušit generování' : 'Generovat z přihlášek';
  const generateIcon = setup.open ? 'close' : 'list-plus';
  const toggleSetup = setup.open ? setup.closeSetup : setup.openSetup;

  if (!hasEntries) {
    return (
      <div className={styles.toolbar}>
        <Button
          size="sm"
          icon={generateIcon}
          aria-pressed={setup.open}
          disabled={setup.generating}
          onClick={toggleSetup}
        >
          {generateLabel}
        </Button>
      </div>
    );
  }

  return (
    <div className={styles.toolbar}>
      <div className={styles.filters}>
        <Input
          size="sm"
          type="search"
          aria-label="Hledat závodníka"
          placeholder="Jméno, oddíl, číslo"
          className={styles.search}
          value={filter.query}
          onChange={(event) => onFilterChange({ ...filter, query: event.target.value })}
        />
        <Select
          size="sm"
          aria-label="Kategorie"
          className={styles.category}
          value={filter.categoryKey}
          onChange={(event) => onFilterChange({ ...filter, categoryKey: event.target.value })}
        >
          <option value="">Všechny kategorie</option>
          {categories.map((category) => (
            <option key={category.key} value={category.key}>
              {category.category_name}
            </option>
          ))}
        </Select>
      </div>
      <div className={styles.actions}>
        <Menu
          label="Listina"
          icon="list"
          busy={setup.generating}
          items={[
            { id: 'generate', label: generateLabel, icon: generateIcon, onSelect: toggleSetup },
            {
              id: 'clear',
              label: 'Smazat listinu',
              icon: 'trash',
              danger: true,
              separated: true,
              onSelect: onClear,
            },
          ]}
        />
        <Menu
          label="Tisk"
          icon="printer"
          busy={pdf.generating}
          items={[
            {
              id: 'run1',
              label: 'Startovka 1. kola',
              icon: 'printer',
              onSelect: () => printStartList(1),
            },
            {
              id: 'run2',
              label: 'Startovka 2. kola',
              icon: 'printer',
              note: 'Pořadí jako 1. kolo, bez DSQ/DNF/DNS',
              onSelect: () => printStartList(2, SECOND_RUN_SAME),
            },
            {
              id: 'run2-by-results',
              label: '2. kolo podle výsledků',
              icon: 'list-numbered',
              note: 'Nejrychlejší startuje první',
              onSelect: () => printStartList(2, SECOND_RUN_BY_RESULTS),
            },
            {
              id: 'clubs',
              label: 'Rozpis po klubech',
              icon: 'users',
              separated: true,
              onSelect: printClubList,
            },
          ]}
        />
        <ButtonLink to="/timekeeper/timing" size="sm" variant="primary" iconEnd="arrow-right">
          Zadávání časů
        </ButtonLink>
      </div>
    </div>
  );
}
