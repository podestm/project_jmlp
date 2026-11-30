import { Icon, VisuallyHidden } from '../../../ms/index.js';
import { isPublished } from '../../../../utils/races.js';
import styles from './RaceDocuments.module.css';

/** Adresa souboru z cesty na disku (u starých záznamů i absolutní); bez souboru nic. */
const fileUrl = (path) => path && `/uploads/documents/${path.split('/').pop()}`;

/**
 * Dokumenty závodu v řádku seznamu. Odkazy míří na veřejné trvalé adresy
 * závodu, ne na konkrétní soubor – po výměně přílohy zůstávají platné.
 * Koncept veřejnou adresu nemá (404), odkazuje se proto přímo na soubor.
 */
export default function RaceDocuments({ race }) {
  const published = isPublished(race);
  const links = [
    race.proposition_file_id && {
      href: published ? `/races/${race.id}/proposition` : fileUrl(race.proposition_file_path),
      label: 'Propozice',
    },
    race.results_file_id && {
      href: published ? `/races/${race.id}/results` : fileUrl(race.results_file_path),
      label: 'Výsledky',
    },
  ].filter((link) => link?.href);

  if (links.length === 0)
    return (
      <span className={styles.none}>
        —<VisuallyHidden> bez dokumentů</VisuallyHidden>
      </span>
    );

  return (
    <span className={styles.links}>
      {links.map(({ href, label }) => (
        <a key={href} href={href} target="_blank" rel="noopener noreferrer" className={styles.link}>
          <Icon name="file-text" size={16} />
          {label}
        </a>
      ))}
    </span>
  );
}
