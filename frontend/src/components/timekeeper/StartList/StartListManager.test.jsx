import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROW_EDIT_SETTLED_EVENT } from '../../../offline/localEdits.js';
import { ENTRY_REMAPPED_EVENT } from '../../../offline/offlineEntries.js';

const api = { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn(), deleteOnline: vi.fn() };
vi.mock('../../../config/timekeeperApi.js', () => ({ TimekeeperAPI: api }));
vi.mock('../../../offline/useSyncStatus.js', () => ({
  useSyncStatus: () => ({ isOnline: true, queueStats: { total: 0 } }),
}));

const { default: StartListManager } = await import('./StartListManager.jsx');
const { SELECTED_RACE_KEY } = await import('../frame/selectedRace.js');

const CATEGORIES = [
  { id: 1, name: 'Myšáci dívky', sex: 2 },
  { id: 2, name: 'Myšáci chlapci', sex: 1 },
];

let rows;
const renderScreen = () =>
  render(
    <MemoryRouter>
      <StartListManager />
    </MemoryRouter>,
  );

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(SELECTED_RACE_KEY, '7');
  rows = [];
  api.get.mockReset().mockImplementation(async (url) => {
    if (url === '/api/timekeeper/races/7/start-list') return rows;
    if (url === '/api/timekeeper/categories') return CATEGORIES;
    return [];
  });
  api.post.mockReset().mockResolvedValue({ message: 'Vygenerováno 2 závodníků' });
});

describe('startovní listina', () => {
  it('prázdná listina nabídne generování; pořadí kategorií jde změnit', async () => {
    renderScreen();
    expect(await screen.findByText('Startovní listina je prázdná')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tisk' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Generovat z přihlášek' }));
    const panel = await screen.findByRole('complementary', { name: 'Generování listiny' });
    await within(panel).findByText('Myšáci dívky');
    await userEvent.click(
      within(panel).getByRole('button', { name: /Posunout Myšáci dívky.* dolů/ }),
    );

    rows = [
      {
        id: 1,
        start_number: 1,
        racer_name: 'Ema',
        racer_surname: 'Malá',
        category_id: 2,
        category_name: 'Myšáci chlapci',
        excluded: false,
      },
    ];
    await userEvent.click(within(panel).getByRole('button', { name: 'Vygenerovat listinu' }));

    expect(api.post).toHaveBeenCalledWith('/api/timekeeper/races/7/start-list/generate', {
      category_order: [2, 1],
    });
    expect(await screen.findByText('Malá Ema')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tisk' })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Generování listiny' })).toBeNull();
  });

  it('bez vybraného závodu jen odkaz do Přehledu', () => {
    localStorage.clear();
    renderScreen();
    expect(screen.getByText('Vyberte závod')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generovat z přihlášek' })).toBeNull();
  });

  describe('with racers', () => {
    const racer = (overrides) => ({
      racer_name: 'Ema',
      racer_year: 2017,
      club_name: 'Vzorov',
      category_id: 1,
      category_name: 'Myšáci dívky',
      category_rank: 1,
      set_color: 'blue',
      excluded: false,
      ...overrides,
    });

    beforeEach(() => {
      api.delete.mockReset().mockResolvedValue({});
      api.put.mockReset();
      api.deleteOnline.mockReset().mockResolvedValue({ message: 'Listina smazána' });
      rows = [
        racer({ id: 1, start_number: 1, racer_surname: 'Malá', race_number_actual: 11 }),
        racer({
          id: 2,
          start_number: 2,
          racer_surname: 'Habr',
          racer_name: 'Matěj',
          race_number_actual: 12,
          category_id: 2,
          category_name: 'Myšáci chlapci',
          category_rank: 2,
        }),
      ];
    });

    it('narrows the list by text and category and clears both filters at once', async () => {
      renderScreen();
      await screen.findByText('Malá Ema');

      await userEvent.type(screen.getByRole('searchbox', { name: 'Hledat závodníka' }), 'habr');
      expect(screen.queryByText('Malá Ema')).toBeNull();
      expect(screen.getByText('Habr Matěj')).toBeInTheDocument();

      await userEvent.selectOptions(
        screen.getByRole('combobox', { name: 'Kategorie' }),
        'Myšáci dívky',
      );
      expect(screen.getByText('Nikdo neodpovídá hledání')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Zrušit filtry' }));
      expect(screen.getByText('Malá Ema')).toBeInTheDocument();
      expect(screen.getByText('Habr Matěj')).toBeInTheDocument();
    });

    it('excludes a racer straight from the row', async () => {
      api.put.mockResolvedValue({ entry: { ...rows[0], excluded: true } });
      renderScreen();

      await userEvent.click(await screen.findByRole('button', { name: 'Vyřadit Malá Ema' }));

      expect(api.put).toHaveBeenCalledWith('/api/timekeeper/start-list/1/excluded', {
        excluded: true,
      });
      expect(await screen.findByRole('button', { name: 'Vrátit Malá Ema' })).toBeInTheDocument();
    });

    it('removes a racer from the opened edit row only after confirmation', async () => {
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Upravit Malá Ema' }));
      expect(screen.getByLabelText('Příjmení')).toHaveValue('Malá');

      await userEvent.click(screen.getByRole('button', { name: 'Odebrat závodníka' }));
      const dialog = await screen.findByRole('dialog', {
        name: 'Odebrat Malá Ema ze startovní listiny?',
      });
      expect(api.delete).not.toHaveBeenCalled();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Odebrat' }));

      expect(api.delete).toHaveBeenCalledWith('/api/timekeeper/start-list/1');
    });

    it('closes the edit row after a removal that still waits in the offline queue', async () => {
      api.delete.mockResolvedValue({ queued: true, offline: true });
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Upravit Malá Ema' }));

      await userEvent.click(screen.getByRole('button', { name: 'Odebrat závodníka' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Odebrat' }));

      expect(await screen.findByText(/Změna čeká na synchronizaci/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Uložit' })).toBeNull();
    });

    it('keeps an open edit when an offline addition gets its server id', async () => {
      rows = [racer({ id: -5, start_number: 1, racer_surname: 'Malá' })];
      api.put.mockResolvedValue({ queued: true, localEntry: { race_number_actual: 14 } });
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Upravit Malá Ema' }));
      const surname = screen.getByLabelText('Příjmení');
      await userEvent.clear(surname);
      await userEvent.type(surname, 'Velká');

      act(() => {
        window.dispatchEvent(
          new CustomEvent(ENTRY_REMAPPED_EVENT, {
            detail: {
              tempId: -5,
              serverId: 77,
              entry: { ...rows[0], id: 77, start_number: 42, race_number_display: 'A42' },
            },
          }),
        );
      });
      expect(screen.getByLabelText('Příjmení')).toHaveValue('Velká');
      await userEvent.click(screen.getByRole('button', { name: 'Uložit' }));

      expect(api.put).toHaveBeenCalledWith(
        '/api/timekeeper/start-list/77',
        expect.objectContaining({
          racer_surname: 'Velká',
          start_number: 42,
          race_number_display: 'A42',
        }),
      );
      expect(await screen.findByText('Velká Ema')).toBeInTheDocument();
    });

    it('returns a row to the server values when its offline edit is refused', async () => {
      rows = [racer({ id: 1, start_number: 1, racer_surname: 'Opravená' })];
      renderScreen();
      await screen.findByText('Opravená Ema');

      act(() => {
        window.dispatchEvent(
          new CustomEvent(ROW_EDIT_SETTLED_EVENT, {
            detail: { entryId: 1, changes: { racer_surname: 'Malá' } },
          }),
        );
      });

      expect(screen.getByText('Malá Ema')).toBeInTheDocument();
    });

    it('drops the filter when the list is generated again', async () => {
      renderScreen();
      await userEvent.type(
        await screen.findByRole('searchbox', { name: 'Hledat závodníka' }),
        'habr',
      );

      await userEvent.click(screen.getByRole('button', { name: 'Listina' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Generovat z přihlášek' }));
      const panel = await screen.findByRole('complementary', { name: 'Generování listiny' });
      await userEvent.click(
        await within(panel).findByRole('button', { name: 'Vygenerovat listinu' }),
      );

      expect(await screen.findByText('Malá Ema')).toBeInTheDocument();
      expect(screen.getByRole('searchbox', { name: 'Hledat závodníka' })).toHaveValue('');
    });

    it('keeps an unfinished edit on screen while searching for someone else', async () => {
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Upravit Malá Ema' }));
      await userEvent.type(screen.getByLabelText('Příjmení'), 'ová');

      await userEvent.type(screen.getByRole('searchbox', { name: 'Hledat závodníka' }), 'habr');

      expect(screen.getByLabelText('Příjmení')).toHaveValue('Maláová');
      expect(screen.getByText('Habr Matěj')).toBeInTheDocument();
    });

    it('falls back to all categories when the chosen one disappears', async () => {
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Upravit Malá Ema' }));
      const category = screen.getByRole('combobox', { name: 'Kategorie' });
      await userEvent.selectOptions(category, 'Myšáci dívky');
      rows = rows.slice(1);

      await userEvent.click(screen.getByRole('button', { name: 'Odebrat závodníka' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Odebrat' }));

      expect(await screen.findByText('Habr Matěj')).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Kategorie' })).toHaveValue('');
    });

    it('previews the bib of a newly typed system number', async () => {
      const loadRows = api.get.getMockImplementation();
      api.get.mockImplementation(async (url) =>
        url === '/api/timekeeper/race-number-options'
          ? [{ display_number: 'A45', actual_number: 45, set_color: 'rose' }]
          : loadRows(url),
      );
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Upravit Malá Ema' }));

      await userEvent.type(screen.getByLabelText('Systém'), 'a45');

      expect(screen.getByText('45')).toHaveStyle({ '--bib-color': 'var(--ms-bib-rose)' });
    });

    it('asks before deleting the whole list from the menu', async () => {
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Listina' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Smazat listinu' }));

      const dialog = await screen.findByRole('dialog', { name: 'Smazat celou startovní listinu?' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Zrušit' }));

      expect(api.deleteOnline).not.toHaveBeenCalled();
      expect(screen.getByText('Malá Ema')).toBeInTheDocument();
    });

    it('offers all four prints in one menu', async () => {
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Tisk' }));

      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
        'Startovka 1. kola',
        'Startovka 2. kola',
        '2. kolo podle výsledků',
        'Rozpis po klubech',
      ]);
    });
  });
});
