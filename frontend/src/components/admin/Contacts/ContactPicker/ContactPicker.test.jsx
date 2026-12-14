import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ContactPicker } from './ContactPicker.jsx';

const CONTACTS = [
  { id: 1, kind: 'official', name: 'Jan Vzorový', position: 'Komisař', email: 'jan@example.com' },
  { id: 2, kind: 'club', name: 'Lyžařský klub Testov', position: null, email: 'klub@test.cz' },
  { id: 3, kind: 'other', name: 'Eva Zkušební', position: 'Rozhodčí', email: 'eva@test.cz' },
];

function PickerWithState({ onSubmit }) {
  const [ids, setIds] = useState([1]);
  return (
    <form onSubmit={onSubmit}>
      <ContactPicker label="Kontakty" contacts={CONTACTS} selectedIds={ids} onChange={setIds} />
    </form>
  );
}

describe('ContactPicker', () => {
  it('keeps a contact selected while the search hides it', async () => {
    render(<PickerWithState />);

    await userEvent.type(screen.getByRole('searchbox', { name: 'Hledat kontakt' }), 'rozhodci');
    expect(screen.queryByLabelText('Jan Vzorový')).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Eva Zkušební'));
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Hledat kontakt' }));

    expect(screen.getByLabelText('Jan Vzorový')).toBeChecked();
    expect(screen.getByLabelText('Eva Zkušební')).toBeChecked();
    expect(screen.getByRole('group', { name: 'Kontakty (2)' })).toBeInTheDocument();
  });

  it('clears the whole selection', async () => {
    render(<PickerWithState />);

    await userEvent.click(screen.getByRole('button', { name: 'Zrušit výběr' }));

    expect(screen.getByLabelText('Jan Vzorový')).not.toBeChecked();
  });

  it('does not submit the surrounding form on Enter in the search', async () => {
    const onSubmit = vi.fn((event) => event.preventDefault());
    render(<PickerWithState onSubmit={onSubmit} />);

    await userEvent.type(screen.getByRole('searchbox', { name: 'Hledat kontakt' }), 'eva{Enter}');

    expect(onSubmit).not.toHaveBeenCalled();
  });
});
