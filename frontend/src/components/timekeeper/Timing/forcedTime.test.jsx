import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';

import { TimekeeperAuthProvider } from '../../../config/timekeeperAuth.jsx';
import { START_LIST_REVISION_EVENT } from '../../../offline/localEdits.js';
import { resetTimekeeperDb, setOnline, startListEntry } from '../../../test/helpers.js';
import { SerialSessionProvider } from '../SerialSessionProvider.jsx';
import { SELECTED_RACE_KEY } from '../frame/selectedRace.js';
import TimingEntry from './TimingEntry.jsx';

const RACE_ID = 10;

beforeEach(async () => {
  await resetTimekeeperDb();
  setOnline(true);
  localStorage.setItem('auth_token', 'token-pro-test');
  localStorage.setItem(SELECTED_RACE_KEY, String(RACE_ID));
  const row = startListEntry({ race_id: RACE_ID, category_id: 5, time1: 31, time_sum: 31 });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => ({
      ok: true,
      status: 200,
      json: async () => (String(url).includes('/start-list') ? [row] : []),
    })),
  );
});

it('the fields and the total follow a forced time on an open Timing screen', async () => {
  render(
    <MemoryRouter>
      <TimekeeperAuthProvider>
        <SerialSessionProvider>
          <TimingEntry />
        </SerialSessionProvider>
      </TimekeeperAuthProvider>
    </MemoryRouter>,
  );
  await screen.findByDisplayValue('31');

  act(() => {
    window.dispatchEvent(
      new CustomEvent(START_LIST_REVISION_EVENT, {
        detail: { revisions: { 1: 'r2' }, times: { 1: { time1: 30, time2: 45 } } },
      }),
    );
  });

  expect(screen.getByDisplayValue('45')).toBeInTheDocument();
  expect(screen.getByText(/^75[.,]00$/)).toBeInTheDocument();
});
