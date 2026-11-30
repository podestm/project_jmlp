import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { TimekeeperAuthProvider } from '../../../config/timekeeperAuth.jsx';
import { resetTimekeeperDb, setOnline } from '../../../test/helpers.js';
import { SerialSessionProvider } from '../SerialSessionProvider.jsx';
import TimingEntry from './TimingEntry.jsx';

const race = (id, areal_name, fields) => ({
  id,
  areal_name,
  race_nr: `JMLP2026-0${id}`,
  datum: '2026-10-10',
  ...fields,
});

const RACES = [
  race(1, 'Publikovaný', { published: true, has_start_list: false }),
  race(2, 'Koncept', { published: false, has_start_list: false }),
];

beforeEach(async () => {
  await resetTimekeeperDb();
  localStorage.clear();
  setOnline(true);
  localStorage.setItem('auth_token', 'token-pro-test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => ({
      ok: true,
      status: 200,
      json: async () => (String(url).split('?')[0] === '/api/timekeeper/races' ? RACES : []),
    })),
  );
});

it('the race select does not offer a draft nobody works on', async () => {
  render(
    <MemoryRouter>
      <TimekeeperAuthProvider>
        <SerialSessionProvider>
          <TimingEntry />
        </SerialSessionProvider>
      </TimekeeperAuthProvider>
    </MemoryRouter>,
  );

  expect(await screen.findByRole('option', { name: /Publikovaný/ })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /Koncept/ })).toBeNull();
});
