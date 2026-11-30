import { Icon } from '../../../ms/index.js';
import { buttonClassName } from '../../../ms/Button/Button.jsx';
import styles from './ImportButton.module.css';

/** Výběr CSV souboru s přihláškami jako tlačítko; stejný soubor jde vybrat znovu. */
export function ImportButton({ busy = false, onFile }) {
  const handleChange = (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) onFile(file);
  };

  return (
    <label className={buttonClassName({ size: 'sm', className: styles.button })}>
      <Icon name="upload" size={16} />
      <span>{busy ? 'Importuji…' : 'Import CSV'}</span>
      <input
        type="file"
        accept=".csv,text/csv"
        className={styles.file}
        disabled={busy}
        onChange={handleChange}
      />
    </label>
  );
}
