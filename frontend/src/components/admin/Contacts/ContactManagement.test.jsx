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

const GROUPS = [{ id: 7, name: 'Pořadatelé', contact_ids: [1, 3] }];

describe('ContactManagement', () => {
  beforeEach(() => {
    mockGet
      .mockReset()
      .mockImplementation(async (url) => (url === '/api/admin/contacts' ? CONTACTS : GROUPS));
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

  it('lists people who only get e-mails separately', async () => {
    const extra = { ...CONTACTS[0], id: 4, kind: 'other', name: 'Eva Zkušební', position: null };
    mockGet.mockImplementation(async (url) =>
      url === '/api/admin/contacts' ? [...CONTACTS, extra] : [],
    );
    render(<ContactManagement />);

    expect(await screen.findByRole('table', { name: 'Jen e-maily' })).toHaveTextContent(
      'Eva Zkušební',
    );
    expect(screen.getByText('1 ve výboru · 2 kluby · 1 jen e-maily')).toBeInTheDocument();
  });

  it('creates a group from chosen contacts', async () => {
    mockPost.mockResolvedValue([...GROUPS, { id: 8, name: 'Trenéři', contact_ids: [2] }]);
    render(<ContactManagement />);
    await screen.findByRole('table', { name: 'Skupiny' });

    await userEvent.click(screen.getByRole('button', { name: 'Nová skupina' }));
    const dialog = screen.getByRole('dialog', { name: 'Nová skupina' });
    await userEvent.type(within(dialog).getByLabelText(/Název skupiny/), 'Trenéři');
    await userEvent.click(within(dialog).getByLabelText('Ski klub Beta'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Uložit skupinu' }));

    expect(mockPost).toHaveBeenCalledWith('/api/admin/contact-groups', {
      name: 'Trenéři',
      contact_ids: [2],
    });
    const groups = await screen.findByRole('table', { name: 'Skupiny' });
    expect(within(groups).getByText('Trenéři')).toBeInTheDocument();
    expect(within(groups).getByText('1 kontakt')).toBeInTheDocument();
  });

  it('keeps the group dialog open with the reason when saving fails', async () => {
    mockPut.mockRejectedValue(new Error('Skupina s tímto názvem už existuje.'));
    render(<ContactManagement />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Upravit skupinu Pořadatelé' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Uložit skupinu' }));

    const dialog = screen.getByRole('dialog', { name: 'Upravit skupinu Pořadatelé' });
    expect(
      await within(dialog).findByText('Skupina s tímto názvem už existuje.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Název skupiny/)).toHaveValue('Pořadatelé');
  });

  it('deletes a group only after confirming', async () => {
    mockDelete.mockResolvedValue([]);
    render(<ContactManagement />);

    await userEvent.click(await screen.findByRole('button', { name: 'Smazat skupinu Pořadatelé' }));
    expect(mockDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Smazat skupinu' }));

    expect(mockDelete).toHaveBeenCalledWith('/api/admin/contact-groups/7');
    expect(await screen.findByText('Skupina smazána')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Skupiny' })).not.toBeInTheDocument();
  });
});
