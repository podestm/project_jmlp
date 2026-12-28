// Závody, na které se nepřihlašuje přes web: místo formuláře ukážou hlášku,
// kam přihlášku poslat. Klíč je id závodu; hláška se zobrazí jen při zavřené
// registraci.
export const REGISTRATION_NOTICES = {
  // Čenkovice 17. 1. 2027, O pohár Rampušáka
  137: {
    // Stránka závodu v evidenci SLČR, kde kluby přihlašují své členy.
    slcrUrl: 'https://evidence.czech-ski.com/kalendar-a-vysledky/7268/informace-o-zavode',
    email: 'potstejnsky.racing@gmail.com',
    deadline: 'čtvrtek 14. 1. 2027 ve 20:00',
    // Stejný okamžik pro porovnání: od něj hláška už k přihlášení nezve.
    closesAt: '2027-01-14T20:00:00+01:00',
  },
};
