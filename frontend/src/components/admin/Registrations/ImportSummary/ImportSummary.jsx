import styles from './ImportSummary.module.css';

/**
 * Co import přeskočí: počet už přihlášených a řádky, které se nepodařilo
 * přiřadit závodníkovi z registru, i s důvodem.
 */
export function ImportSummary({ already, rejected }) {
  return (
    <div className={styles.summary}>
      {already > 0 && <p className={styles.line}>Už přihlášení: {already}</p>}
      {rejected.length > 0 && (
        <>
          <p className={styles.line}>Nepřevezme se: {rejected.length}</p>
          <ul className={styles.rejected} aria-label="Nepřevzaté řádky" tabIndex={0}>
            {rejected.map((row) => (
              <li key={row.line}>
                Řádek {row.line}: {row.label || '—'}. {row.reason}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
