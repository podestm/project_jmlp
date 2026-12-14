import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../config/auth.jsx';
import { useConfirm } from '../../../hooks/useConfirm.jsx';
import { Alert, EmptyState, LoadingState, Paska } from '../../ms/index.js';
import AdminPage from '../frame/AdminPage/AdminPage.jsx';
import { MailDetail } from './MailDetail/MailDetail.jsx';
import { MailForm } from './MailForm/MailForm.jsx';
import { MailHistory } from './MailHistory/MailHistory.jsx';
import { useMailManagement } from './useMailManagement.js';
import styles from './MailManagement.module.css';

// Server neodesílá doopravdy: stav, o kterém musí správce vědět předem.
const MODE_ALERTS = {
  off: { type: 'warning', title: 'Odesílání e-mailů není na serveru nastavené' },
  dry_run: { type: 'info', title: 'Zkušební web: e-maily se neodesílají, jen se zapíší' },
};

/** E-maily: zpráva vybraným kontaktům a historie. */
export function MailManagement() {
  const { admin } = useAuth();
  const { confirm, confirmElement } = useConfirm();
  const mm = useMailManagement({ confirm, adminEmail: admin?.email });
  const [opened, setOpened] = useState(null);
  // Kolikrát se text vrátil z historie: pokaždé odrolovat k formuláři nahoře.
  const [reuseCount, setReuseCount] = useState(0);
  const formRef = useRef(null);
  const { overview } = mm;
  const modeAlert = overview && MODE_ALERTS[overview.mode];

  // V efektu, ne v obsluze: zavřený dialog nejdřív vrátí fokus (a stránku) do historie.
  useEffect(() => {
    if (reuseCount > 0) formRef.current?.scrollIntoView?.({ block: 'start' });
  }, [reuseCount]);

  const handleReuse = () => {
    mm.reuse(opened);
    setOpened(null);
    setReuseCount((count) => count + 1);
  };

  return (
    <AdminPage title="E-maily">
      {modeAlert && <Alert compact {...modeAlert} />}
      {mm.message && (
        <Alert
          key={mm.message.text}
          type={mm.message.type}
          compact
          title={mm.message.text}
          onDismiss={overview ? () => mm.setMessage(null) : undefined}
        />
      )}
      {!overview && !mm.message && <LoadingState label="Načítám e-maily…" />}
      {overview && (
        <>
          <div ref={formRef}>
            <MailForm
              overview={overview}
              contacts={mm.contacts}
              groups={mm.groups}
              form={mm.form}
              setForm={mm.setForm}
              sending={mm.sending}
              onSendTest={mm.sendTest}
              onSendToContacts={mm.sendToContacts}
            />
          </div>
          <section className={styles.history}>
            <Paska>Historie</Paska>
            {overview.mails.length === 0 ? (
              <EmptyState icon="inbox" title="Zatím žádné e-maily" />
            ) : (
              <MailHistory mails={overview.mails} onOpen={setOpened} />
            )}
          </section>
        </>
      )}
      {opened && <MailDetail mail={opened} onReuse={handleReuse} onClose={() => setOpened(null)} />}
      {confirmElement}
    </AdminPage>
  );
}
