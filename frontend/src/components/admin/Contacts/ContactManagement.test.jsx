import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPut = vi.fn();
const mockDelete = vi.fn();
vi.mock('../../../config/api.js', () => ({
  AdminAPI: {
    get: (...args) => mockGet(...args),
    post: (...args) => mockPost(...args),
    put: (...args) => mockPut(...args),
    delete: (...args) => mockDelete(...args),
  },
}));

const { default: ContactManagement } = await import('./ContactManagement.jsx');

const CONTACTS = [
  {
    id: 1,
    kind: 'official',
    name: 'Jan Vzorový',
    position: 'Komisař soutěže',
    email: 'jan@example.com',
    sort_order: 1,
  },
  {
    id: 2,
    kind: 'club',
    name: 'Ski klub Beta',
    position: null,
    email: 'beta@test.cz',
    sort_order: 1,
  },
  {
    id: 3,
    kind: 'club',
    name: 'Ski klub Alfa',
    position: null,
    email: 'alfa@test.cz',
    sort_order: 2,
  },
];

describe('ContactManagement', () => {
  beforeEach(() => {
    mockGet.mockReset().mockResolvedValue(CONTACTS);
    mockPost.mockReset().mockResolvedValue({});
    mockPut.mockReset().mockResolvedValue({});
    mockDelete.mockReset().mockResolvedValue({});
  });

  it('lists the committee and the clubs alphabetically', async () => {
    render(<ContactManagement />);

    const clubs = await screen.findByRole('table', { name: 'Kluby' });
    const names = within(clubs)
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0].textContent);
    expect(names).toEqual(['Ski klub Alfa', 'Ski klub Beta']);
    expect(screen.getByRole('table', { name: 'Soutěžní výbor' })).toHaveTextContent(
      'Komisař soutěže',
    );
    expect(screen.getByText('1 ve výboru · 2 kluby')).toBeInTheDocument();
  });

  it('adds a club without a position', async () => {
    render(<ContactManagement />);
    await screen.findByRole('table', { name: 'Kluby' });

    await userEvent.click(screen.getByRole('button', { name: 'Přidat kontakt' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Název klubu/), 'Lyžařský klub Testov');
    await userEvent.type(within(dialog).getByLabelText(/E-mail/), 'klub@test.cz');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Přidat kontakt' }));

    expect(mockPost).toHaveBeenCalledWith('/api/admin/contacts', {
      kind: 'club',
      name: 'Lyžařský klub Testov',
      position: null,
      email: 'klub@test.cz',
    });
    expect(await screen.findByText('Kontakt přidán')).toBeInTheDocument();
  });

  it('edits a committee member', async () => {
    render(<ContactManagement />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Upravit kontakt Jan Vzorový' }),
    );
    const email = screen.getByLabelText(/E-mail/);
    await userEvent.clear(email);
    await userEvent.type(email, 'novy@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Uložit změny' }));

    expect(mockPut).toHaveBeenCalledWith('/api/admin/contacts/1', {
      kind: 'official',
      name: 'Jan Vzorový',
      position: 'Komisař soutěže',
      email: 'novy@example.com',
    });
  });

  it('deletes a contact only after confirming', async () => {
    render(<ContactManagement />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Smazat kontakt Ski klub Alfa' }),
    );
    expect(mockDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Smazat kontakt' }));

    expect(mockDelete).toHaveBeenCalledWith('/api/admin/contacts/3');
  });

  it('does not pretend the list is empty when it cannot be loaded', async () => {
    mockGet.mockReset().mockRejectedValue(new Error('Server neodpověděl'));
    render(<ContactManagement />);

    expect(await screen.findByText('Server neodpověděl')).toBeInTheDocument();
    expect(screen.queryByText('Zatím žádné kontakty')).not.toBeInTheDocument();
  });
});
