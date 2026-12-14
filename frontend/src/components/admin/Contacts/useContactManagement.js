import { useCallback, useEffect, useState } from 'react';
import { AdminAPI } from '../../../config/api.js';
import { contactForm, contactPayload, emptyContactForm } from './contacts.js';

/**
 * Data a akce správy kontaktů: načtení, formulář nového / upravovaného
 * kontaktu a smazání s potvrzením.
 * @param {{confirm: Function}} options - confirm z useConfirm komponenty
 */
export function useContactManagement({ confirm }) {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [formData, setFormData] = useState(emptyContactForm);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setContacts(await AdminAPI.get('/api/admin/contacts'));
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      setMessage({ type: 'danger', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setFormData(emptyContactForm());
    setShowForm(true);
  };

  const openEdit = (contact) => {
    setEditing(contact);
    setFormData(contactForm(contact));
    setShowForm(true);
  };

  const closeForm = () => setShowForm(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    try {
      setSaving(true);
      if (editing) {
        await AdminAPI.put(`/api/admin/contacts/${editing.id}`, contactPayload(formData));
        setMessage({ type: 'success', text: 'Kontakt uložen' });
      } else {
        await AdminAPI.post('/api/admin/contacts', contactPayload(formData));
        setMessage({ type: 'success', text: 'Kontakt přidán' });
      }
      setShowForm(false);
      await load();
    } catch (err) {
      setMessage({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const deleteContact = async (contact) => {
    const confirmed = await confirm({
      title: `Smazat kontakt ${contact.name}?`,
      message:
        contact.kind === 'other'
          ? 'Kontakt už nedostane hromadné e-maily.'
          : 'Kontakt zmizí ze stránky Kontakty a nedostane hromadné e-maily.',
      confirmLabel: 'Smazat kontakt',
      danger: true,
      icon: 'trash',
    });
    if (!confirmed) return;
    try {
      await AdminAPI.delete(`/api/admin/contacts/${contact.id}`);
      setMessage({ type: 'success', text: 'Kontakt smazán' });
      await load();
    } catch (err) {
      setMessage({ type: 'danger', text: err.message });
    }
  };

  return {
    contacts,
    loading,
    loadFailed,
    saving,
    message,
    setMessage,
    showForm,
    editing,
    formData,
    setFormData,
    openCreate,
    openEdit,
    closeForm,
    handleSubmit,
    deleteContact,
  };
}
