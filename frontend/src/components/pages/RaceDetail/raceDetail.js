// Popisky detailu závodu z dat GET /races/{id}.
import { raceMethod, raceOrder } from '../../../utils/races.js';
import { fixEncoding } from '../../../utils/text.js';

/** „1. závod sezóny“, bez známého pořadí prázdné. Samotný kód závodu web neukazuje. */
export const raceEyebrow = (race) => {
  const order = raceOrder(race);
  return order ? `${order}. závod sezóny` : '';
};

/** Název závodu = areál; bez areálu obecný nadpis. */
export const raceTitle = (race) => {
  const name = fixEncoding(race.areal_name);
  return name && name !== 'Bez areálu' ? name : 'Detail závodu';
};

/** Pořadatel, pokud je vyplněný. */
export const raceOrganizer = (race) => {
  const name = fixEncoding(race.organizer_name);
  return name && name !== 'Neznámý organizátor' ? name : null;
};

export { raceMethod };
