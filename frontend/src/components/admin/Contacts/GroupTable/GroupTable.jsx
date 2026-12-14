import { IconButton, Table, TableScroll } from '../../../ms/index.js';
import { contactCount } from '../contacts.js';
import styles from './GroupTable.module.css';

/** Skupiny kontaktů pro hromadné e-maily s úpravou a smazáním. */
export function GroupTable({ groups, onEdit, onDelete }) {
  return (
    <TableScroll label="Skupiny">
      <Table caption="Skupiny">
        <thead>
          <tr>
            <th scope="col">Název</th>
            <th scope="col">Členové</th>
            <th scope="col" data-align="end">
              Akce
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group.id}>
              <td className={styles.name}>{group.name}</td>
              <td>{contactCount(group.contact_ids.length)}</td>
              <td data-align="end">
                <span className={styles.actions}>
                  <IconButton
                    icon="pencil"
                    label={`Upravit skupinu ${group.name}`}
                    onClick={() => onEdit(group)}
                  />
                  <IconButton
                    icon="trash"
                    variant="danger"
                    label={`Smazat skupinu ${group.name}`}
                    onClick={() => onDelete(group)}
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
