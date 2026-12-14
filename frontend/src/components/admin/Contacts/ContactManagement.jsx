import { useConfirm } from '../../../hooks/useConfirm.jsx';
import { Alert, Button, EmptyState, LoadingState, Paska } from '../../ms/index.js';
import AdminPage from '../frame/AdminPage/AdminPage.jsx';
import ContactDialog from './ContactDialog/ContactDialog.jsx';
import ContactTable from './ContactTable/ContactTable.jsx';
import { GroupDialog } from './GroupDialog/GroupDialog.jsx';
import { GroupTable } from './GroupTable/GroupTable.jsx';
import { contactsMeta, splitContacts } from './contacts.js';
import { useContactGroups } from './useContactGroups.js';
import { useContactManagement } from './useContactManagement.js';
import styles from './ContactManagement.module.css';

/**
 * Kontakty: soutěžní výbor a kluby ze stránky Kontakty, lidé jen pro hromadné
 * e-maily a skupiny příjemců. Přidání a úprava v dialogu, smazání s potvrzením.
 */
export default function ContactManagement() {
  const { confirm, confirmElement } = useConfirm();
  const cm = useContactManagement({ confirm });
  const { contacts, setMessage } = cm;
  const cg = useContactGroups({ confirm, contacts, setMessage });
  const { officials, clubs, others } = splitContacts(contacts);

  return (
    <AdminPage
      title="Kontakty"
      meta={contactsMeta(cm.contacts)}
      actions={
        <>
          <Button size="sm" icon="users" onClick={cg.openCreate}>
            Nová skupina
          </Button>
          <Button variant="primary" size="sm" icon="plus" onClick={cm.openCreate}>
            Přidat kontakt
          </Button>
        </>
      }
    >
      {cm.message && (
        <Alert
          key={cm.message.text}
          type={cm.message.type}
          compact
          title={cm.message.text}
          onDismiss={() => cm.setMessage(null)}
        />
      )}
      {cm.loading && cm.contacts.length === 0 ? (
        <LoadingState label="Načítám kontakty…" />
      ) : cm.loadFailed && cm.contacts.length === 0 ? null : cm.contacts.length === 0 ? (
        <EmptyState icon="mail" title="Zatím žádné kontakty" />
      ) : (
        <>
          <section className={styles.section}>
            <Paska>Soutěžní výbor</Paska>
            {officials.length === 0 ? (
              <EmptyState icon="users" title="Zatím nikdo z výboru" />
            ) : (
              <ContactTable
                caption="Soutěžní výbor"
                contacts={officials}
                onEdit={cm.openEdit}
                onDelete={cm.deleteContact}
              />
            )}
          </section>
          <section className={styles.section}>
            <Paska>Kluby</Paska>
            {clubs.length === 0 ? (
              <EmptyState icon="building" title="Zatím žádný klub" />
            ) : (
              <ContactTable
                caption="Kluby"
                contacts={clubs}
                onEdit={cm.openEdit}
                onDelete={cm.deleteContact}
              />
            )}
          </section>
          {others.length > 0 && (
            <section className={styles.section}>
              <Paska>Jen e-maily</Paska>
              <ContactTable
                caption="Jen e-maily"
                contacts={others}
                onEdit={cm.openEdit}
                onDelete={cm.deleteContact}
              />
            </section>
          )}
          {cg.groups.length > 0 && (
            <section className={styles.section}>
              <Paska>Skupiny pro e-maily</Paska>
              <GroupTable groups={cg.groups} onEdit={cg.openEdit} onDelete={cg.remove} />
            </section>
          )}
        </>
      )}
      {cm.showForm && (
        <ContactDialog
          editing={cm.editing}
          formData={cm.formData}
          setFormData={cm.setFormData}
          saving={cm.saving}
          onSubmit={cm.handleSubmit}
          onClose={cm.closeForm}
        />
      )}
      {cg.dialog && (
        <GroupDialog
          group={cg.dialog.group}
          error={cg.dialog.error}
          contacts={contacts}
          saving={cg.saving}
          onSave={cg.save}
          onClose={cg.close}
        />
      )}
      {confirmElement}
    </AdminPage>
  );
}
