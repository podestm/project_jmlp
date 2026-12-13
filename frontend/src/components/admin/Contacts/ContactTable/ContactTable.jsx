import { IconButton, Table, TableScroll } from '../../../ms/index.js';
import styles from './ContactTable.module.css';

/** Tabulka kontaktů jedné skupiny s úpravou a smazáním. Pod 768 px karty. */
export default function ContactTable({ caption, contacts, onEdit, onDelete }) {
  return (
    <TableScroll label={caption}>
      <Table caption={caption} className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Jméno</th>
            <th scope="col">E-mail</th>
            <th scope="col" data-align="end">
              Akce
            </th>
          </tr>
        </thead>
        <tbody>
          {contacts.map((contact) => (
            <tr key={contact.id}>
              <td>
                <span className={styles.name}>{contact.name}</span>
                {contact.position && <span className={styles.position}>{contact.position}</span>}
              </td>
              <td className={styles.email}>{contact.email}</td>
              <td data-align="end">
                <span className={styles.actions}>
                  <IconButton
                    icon="pencil"
                    label={`Upravit kontakt ${contact.name}`}
                    onClick={() => onEdit(contact)}
                  />
                  <IconButton
                    icon="trash"
                    variant="danger"
                    label={`Smazat kontakt ${contact.name}`}
                    onClick={() => onDelete(contact)}
                  />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}
