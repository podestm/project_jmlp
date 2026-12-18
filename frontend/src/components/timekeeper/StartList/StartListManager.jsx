import { useState } from 'react';
import { useConfirm } from '../../../hooks/useConfirm.jsx';
import { Button, EmptyState, LoadingState, PageHeader } from '../../ms/index.js';
import NoRaceSelected from '../frame/NoRaceSelected/NoRaceSelected.jsx';
import { useSelectedRaceId } from '../frame/selectedRace.js';
import TkPage from '../frame/TkPage/TkPage.jsx';
import PdfPreviewModal from '../PdfPreviewModal.jsx';
import TimekeeperMessage from '../TimekeeperMessage.jsx';
import { filterStartList } from './filterStartList.js';
import GenerateSetupPanel from './GenerateSetupPanel.jsx';
import StartListTable from './StartListTable.jsx';
import StartListToolbar from './StartListToolbar.jsx';
import { useGenerateSetup } from './useGenerateSetup.js';
import { useStartList } from './useStartList.js';
import { useStartListPrint } from './useStartListPrint.js';
import styles from './StartListManager.module.css';

const NO_FILTER = { query: '', categoryKey: '' };

/**
 * Startovní listina (TkStartovniListina): generování z přihlášek, hledání,
 * ruční oprava řádků, vyřazení / vrácení, smazání a tisk. Logika v hoocích
 * useStartList, useGenerateSetup a useStartListPrint.
 */
export default function StartListManager() {
  // Závod se vybírá v Přehledu, tady se jen čte.
  const raceId = useSelectedRaceId();
  const { confirm, confirmElement } = useConfirm();
  const [message, setMessage] = useState(null);
  const [filter, setFilter] = useState(NO_FILTER);
  const [filteredRaceId, setFilteredRaceId] = useState(raceId);
  // Závod jde přepnout i z jiné karty; filtr patří k listině, pro kterou vznikl.
  if (filteredRaceId !== raceId) {
    setFilteredRaceId(raceId);
    setFilter(NO_FILTER);
  }

  const list = useStartList(raceId, { confirm, setMessage });
  const setup = useGenerateSetup(raceId, {
    setMessage,
    onGenerated: () => {
      setFilter(NO_FILTER);
      return list.loadStartList();
    },
  });
  const print = useStartListPrint(raceId, list.startList, setMessage);
  const { pdf } = print;
  const hasEntries = list.startList.length > 0;

  // Kategorie mohla ze startovky zmizet (odebrání, nové generování) – pak platí všechny.
  const isKnownCategory = list.groupedByCategory.some(
    (group) => String(group.key) === filter.categoryKey,
  );
  const activeFilter = isKnownCategory ? filter : { ...filter, categoryKey: '' };

  const content = () => {
    if (list.loading) return <LoadingState label="Načítám startovní listinu…" />;
    if (!hasEntries) {
      return setup.open ? null : <EmptyState icon="list" title="Startovní listina je prázdná" />;
    }
    const groups = filterStartList(list.groupedByCategory, {
      ...activeFilter,
      keepId: list.editingId,
    });
    if (groups.length === 0) {
      return (
        <EmptyState
          icon="search-x"
          title="Nikdo neodpovídá hledání"
          action={
            <Button size="sm" onClick={() => setFilter(NO_FILTER)}>
              Zrušit filtry
            </Button>
          }
        />
      );
    }
    return (
      <StartListTable
        list={list}
        groups={groups}
        categoryPreview={setup.categoryPreview}
        onEdit={list.startEditing}
        onDelete={list.deleteEntry}
        onToggleExcluded={list.toggleExcluded}
      />
    );
  };

  return (
    <TkPage>
      <div className={styles.head}>
        <PageHeader
          variant="app"
          title="Startovní listina"
          meta={
            hasEntries && (
              <>
                Závodníků: <strong className={styles.count}>{list.activeCount}</strong>
                {list.excludedCount > 0 && ` · vyřazeno: ${list.excludedCount}`}
              </>
            )
          }
        />
        {raceId && (
          <StartListToolbar
            hasEntries={hasEntries}
            categories={list.groupedByCategory}
            filter={activeFilter}
            onFilterChange={setFilter}
            setup={setup}
            print={print}
            onClear={list.clearStartList}
          />
        )}
      </div>

      {raceId ? (
        <>
          <TimekeeperMessage message={message} onDismiss={() => setMessage(null)} />
          <div className={setup.open ? styles.withPanel : styles.single}>
            <section className={styles.list} aria-label="Listina po kategoriích">
              {content()}
            </section>
            {setup.open && <GenerateSetupPanel setup={setup} />}
          </div>
        </>
      ) : (
        <NoRaceSelected />
      )}

      {pdf.objectUrl && (
        <PdfPreviewModal
          objectUrl={pdf.objectUrl}
          title={pdf.previewTitle}
          canPublish={false}
          publishing={false}
          onClose={pdf.closePreview}
        />
      )}

      {confirmElement}
    </TkPage>
  );
}
