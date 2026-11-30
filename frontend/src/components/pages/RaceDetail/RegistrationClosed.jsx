import { Icon, Panel, Paska } from '../../ms/index.js';
import styles from './RaceDetail.module.css';

/** Přihláška na závod, na který se přes web přihlásit nedá (ZavodDetailUzavreno). */
export default function RegistrationClosed() {
  return (
    <section className={styles.column} aria-labelledby="prihlaska">
      <Paska id="prihlaska">Přihláška závodníka</Paska>
      <Panel padding="lg">
        <div className={styles.notice}>
          <span className={styles.noticeIcon}>
            <Icon name="lock" size={22} />
          </span>
          <div className={styles.noticeText}>
            <h3 className={styles.noticeTitle}>Na tento závod se teď přihlásit nedá</h3>
            <p>Až pořadatel přihlašování otevře, formulář bude tady.</p>
          </div>
        </div>
      </Panel>
    </section>
  );
}
