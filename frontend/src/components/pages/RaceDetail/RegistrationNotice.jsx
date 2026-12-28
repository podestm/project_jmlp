import { Alert, Paska } from '../../ms/index.js';
import styles from './RaceDetail.module.css';

/** Výrazná hláška u závodu, který přihlášky přijímá mimo web (registrationNotices.js). */
export default function RegistrationNotice({ slcrUrl, email, deadline, closesAt }) {
  const isBeforeDeadline = Date.now() < Date.parse(closesAt);
  // Na úzkém displeji se adresa zalomí za zavináčem, ne uprostřed domény.
  const [user, domain] = email.split('@');

  return (
    <section className={styles.column} aria-labelledby="prihlaska">
      <Paska id="prihlaska">Přihláška závodníka</Paska>
      <Alert type="warning" title="POZOR, ZMĚNA PŘIHLAŠOVÁNÍ!">
        <div className={styles.changeNotice}>
          <p>
            <strong>
              Na tento konkrétní závod se nelze přihlásit přes web jmlp.cz z organizačních důvodů na
              straně pořadatele!
            </strong>
          </p>
          {isBeforeDeadline && (
            <>
              <p>
                Členové SLČR: přes{' '}
                <a href={slcrUrl} target="_blank" rel="noopener noreferrer">
                  stránku tohoto závodu v evidenci SLČR
                </a>
                .
              </p>
              <p>
                Ostatní: e-mailem na{' '}
                <a href={`mailto:${email}`}>
                  {user}@<wbr />
                  {domain}
                </a>
                .
              </p>
            </>
          )}
          <p>
            <strong>Uzávěrka přihlášek: {deadline}!</strong>
          </p>
        </div>
      </Alert>
    </section>
  );
}
