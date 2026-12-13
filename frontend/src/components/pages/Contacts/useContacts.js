import { useCallback, useEffect, useState } from 'react';
import { API } from '../../../config/api.js';

/** Výbor a kluby ze správy kontaktů; status: loading | error | ready. */
export function useContacts() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');

  const load = useCallback(() => {
    setStatus('loading');
    return API.get('/contacts')
      .then((result) => {
        setData(result);
        setStatus('ready');
      })
      .catch(() => setStatus('error'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { officials: data?.officials ?? [], clubs: data?.clubs ?? [], status, reload: load };
}
