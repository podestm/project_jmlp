import { formatDateTimeShort } from '../../../../utils/date.js';
import { Badge, Button, Table, TableScroll } from '../../../ms/index.js';
import { mailStatus } from '../mails.js';
import { recipientsCount } from '../recipients.js';
import styles from './MailHistory.module.css';

/** Historie e-mailů od nejnovějšího, i zkušebních. Pod 768 px karty. */
export function MailHistory({ mails, onOpen }) {
  return (
    <TableScroll label="Odeslané e-maily">
      <Table caption="Odeslané e-maily" className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Předmět</th>
            <th scope="col">Příjemci</th>
            <th scope="col">Stav</th>
            <th scope="col">Kdy</th>
            <th scope="col" data-align="end">
              Akce
            </th>
          </tr>
        </thead>
        <tbody>
          {mails.map((mail) => {
            const { label, tone, icon } = mailStatus(mail);
            return (
              <tr key={mail.id}>
                <td className={styles.subject}>{mail.subject}</td>
                <td>
                  {mail.audience === 'test' ? 'Zkušební' : recipientsCount(mail.recipients.length)}
                </td>
                <td>
                  <Badge size="sm" tone={tone} icon={icon}>
                    {label}
                  </Badge>
                </td>
                <td className={styles.date}>{formatDateTimeShort(mail.created_at)}</td>
                <td data-align="end">
                  <Button
                    size="sm"
                    onClick={() => onOpen(mail)}
                    aria-label={`Zobrazit e-mail ${mail.subject}`}
                  >
                    Zobrazit
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </TableScroll>
  );
}
