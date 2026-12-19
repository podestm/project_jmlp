import { useEffect } from 'react';
import { ROW_EDIT_SETTLED_EVENT } from '../../offline/localEdits.js';

/**
 * Promítne do startovky na obrazovce, jak dopadla úprava řádku z fronty:
 * přijatá převezme údaje ze serveru, odmítnutá se vrátí na původní.
 *
 * @param {function} setStartList setter stavu se startovkou
 */
export const useSettledRowEdits = (setStartList) => {
  useEffect(() => {
    const onSettled = (event) => {
      const { entryId, changes } = event.detail;
      setStartList((prev) =>
        prev.map((entry) => (entry.id === entryId ? { ...entry, ...changes } : entry)),
      );
    };
    window.addEventListener(ROW_EDIT_SETTLED_EVENT, onSettled);
    return () => window.removeEventListener(ROW_EDIT_SETTLED_EVENT, onSettled);
  }, [setStartList]);
};
