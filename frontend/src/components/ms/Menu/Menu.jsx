import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Button from '../Button/Button.jsx';
import Icon from '../Icon/Icon.jsx';
import Tooltip from '../Tooltip/Tooltip.jsx';
import { cx } from '../cx.js';
import styles from './Menu.module.css';

const EDGE = 8;

/**
 * Tlačítko s rozbalovací nabídkou akcí (vzor „menu button“ z WAI-ARIA):
 * po otevření je fokus na první položce, šipky / Home / End posouvají,
 * Escape zavře a vrátí fokus na tlačítko, klik mimo a Tab jen zavřou.
 * - items: [{ id, label, icon, onSelect, note, danger, separated }]
 *   note = poznámka v bublině (2–6 slov), separated = čára nad položkou
 * - busy: akce z nabídky právě probíhá, nabídku nejde otevřít
 */
export function Menu({ label, icon, items, size = 'sm', busy = false, className }) {
  const menuId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [alignStart, setAlignStart] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);

  const menuItems = () => [...(menuRef.current?.querySelectorAll('[role="menuitem"]') ?? [])];

  // Nabídka se zarovnává k pravému okraji tlačítka; u levého kraje okna by
  // z něj vyjela ven, tam se proto zarovná doleva.
  useLayoutEffect(() => {
    if (!isOpen) return;
    const button = buttonRef.current.getBoundingClientRect();
    setAlignStart(button.right - menuRef.current.offsetWidth < EDGE);
    menuItems()[0]?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [isOpen]);

  const closeAndReturnFocus = () => {
    setIsOpen(false);
    buttonRef.current?.focus();
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Tab') {
      setIsOpen(false);
      return;
    }
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeAndReturnFocus();
      return;
    }
    const all = menuItems();
    const index = all.indexOf(document.activeElement);
    const target = {
      ArrowDown: (index + 1) % all.length,
      ArrowUp: (index - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    all[target].focus();
  };

  const handleSelect = (item) => {
    // Fokus se vrací dřív, než akce otevře dialog – ten si ho zapamatuje
    // a po zavření ho vrátí na tlačítko, ne na zmizelou položku.
    closeAndReturnFocus();
    item.onSelect();
  };

  return (
    <div ref={rootRef} className={cx(styles.root, className)}>
      <Button
        ref={buttonRef}
        size={size}
        icon={icon}
        iconEnd={isOpen ? 'chevron-up' : 'chevron-down'}
        busy={busy}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => setIsOpen((open) => !open)}
      >
        {label}
      </Button>
      {isOpen && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          className={cx(styles.menu, alignStart && styles.alignStart)}
          onKeyDown={handleKeyDown}
        >
          {items.map((item) => (
            <div
              key={item.id}
              role="none"
              className={cx(styles.entry, item.separated && styles.separated)}
            >
              <Tooltip text={item.note} placement="start" className={styles.tooltip}>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className={cx(styles.item, item.danger && styles.danger)}
                  onClick={() => handleSelect(item)}
                >
                  {item.icon && <Icon name={item.icon} size={18} />}
                  {item.label}
                </button>
              </Tooltip>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
