import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Contacts from './Contacts.jsx';

const json = (body, ok = true) =>
  Promise.resolve({ ok, status: ok ? 200 : 500, statusText: '', json: async () => body });

const OFFICIALS = [
  { name: 'Jan Vzorový', position: 'Komisař soutěže', email: 'jan@example.com' },
  { name: 'Petra Zkušební', position: 'Soutěžní výbor', email: 'petra@example.com' },
];
const CLUB_NAMES = [
  'Lyžařský klub Testov',
  'SK Kroměříž Test',
  'Ski klub Alfa',
  'Ski klub Beta',
  'Ski klub Gama',
  'Ski klub Delta',
  'Ski klub Epsilon',
  'Ski klub Zeta',
  'Ski klub Éta',
  'Ski klub Théta',
  'Ski klub Ióta',
];
const CLUBS = CLUB_NAMES.map((name, index) => ({
  name,
  position: null,
  email: `klub${index}@test.cz`,
}));

const serveContacts = (response) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => response),
  );
const renderPage = () =>
  render(
    <MemoryRouter>
      <Contacts />
    </MemoryRouter>,
  );

afterEach(() => vi.unstubAllGlobals());

describe('Contacts', () => {
  it('shows the committee from the api and finds a club without diacritics', async () => {
    serveContacts(json({ officials: OFFICIALS, clubs: CLUBS }));
    renderPage();

    expect(
      await screen.findByRole('link', { name: 'Napsat e-mail – Jan Vzorový' }),
    ).toHaveAttribute('href', 'mailto:jan@example.com');

    await userEvent.type(screen.getByLabelText('Najít klub'), 'kromeriz');
    expect(
      screen.getByRole('link', { name: 'Napsat e-mail – SK Kroměříž Test' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Ski klub Alfa')).not.toBeInTheDocument();
  });

  it('shows all clubs only after expanding', async () => {
    serveContacts(json({ officials: OFFICIALS, clubs: CLUBS }));
    renderPage();

    expect(await screen.findAllByRole('link', { name: /^Napsat e-mail – / })).toHaveLength(2 + 9);
    await userEvent.click(screen.getByRole('button', { name: 'Zobrazit všech 11 klubů' }));
    expect(screen.getAllByRole('link', { name: /^Napsat e-mail – / })).toHaveLength(2 + 11);
  });

  it('offers a retry when the contacts cannot be loaded', async () => {
    serveContacts(json({ detail: 'chyba' }, false));
    renderPage();

    expect(await screen.findByText('Kontakty se nepodařilo načíst')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeInTheDocument();
  });

  it('does not show the cup organiser section', async () => {
    serveContacts(json({ officials: OFFICIALS, clubs: CLUBS }));
    renderPage();

    await screen.findByRole('link', { name: 'Napsat e-mail – Jan Vzorový' });
    expect(screen.queryByText('Pořadatel poháru')).not.toBeInTheDocument();
    expect(screen.queryByText(/IČO 04711556/)).not.toBeInTheDocument();
  });
});
