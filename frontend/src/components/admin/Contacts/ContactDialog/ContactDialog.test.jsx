import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ContactDialog from './ContactDialog.jsx';

function DialogWithState() {
  const [formData, setFormData] = useState({ kind: 'club', name: '', position: '', email: '' });
  return (
    <ContactDialog
      editing={null}
      formData={formData}
      setFormData={setFormData}
      saving={false}
      onSubmit={vi.fn()}
      onClose={vi.fn()}
    />
  );
}

describe('ContactDialog', () => {
  it('asks for a position only for a committee member', async () => {
    render(<DialogWithState />);
    expect(screen.getByLabelText(/Název klubu/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Funkce')).not.toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('Soutěžní výbor'));

    expect(screen.getByLabelText(/Jméno/)).toBeInTheDocument();
    expect(screen.getByLabelText('Funkce')).toBeInTheDocument();
  });
});
