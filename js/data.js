// Grunndata: butikkavdelinger, husstand og noen startoppskrifter.
// ANTAGELSE: rekkefølgen på avdelingene følger en typisk norsk dagligvarebutikk
// (frukt/grønt først, frys til slutt). Kan endres under Innstillinger senere.

export const CATEGORIES = [
  { id: 'frukt',    name: 'Frukt og grønt' },
  { id: 'brod',     name: 'Brød og bakevarer' },
  { id: 'kjott',    name: 'Kjøtt og fisk' },
  { id: 'palegg',   name: 'Pålegg' },
  { id: 'meieri',   name: 'Meieri og egg' },
  { id: 'torr',     name: 'Tørrvarer' },
  { id: 'hermetikk',name: 'Hermetikk og sauser' },
  { id: 'krydder',  name: 'Krydder og baking' },
  { id: 'drikke',   name: 'Drikke' },
  { id: 'frys',     name: 'Frysevarer' },
  { id: 'hus',      name: 'Husholdning' },
  { id: 'annet',    name: 'Annet' },
];

// ANTAGELSE: et barn på 11 år spiser omtrent en voksenporsjon (faktor 1).
export const DEFAULT_HOUSEHOLD = {
  members: [
    { id: 'voksen1', name: 'Voksen 1', role: 'adult', portion: 1, alwaysHome: true },
    { id: 'voksen2', name: 'Voksen 2', role: 'adult', portion: 1, alwaysHome: true },
    { id: 'barn',    name: 'Barn',     role: 'child', portion: 1, alwaysHome: false },
  ],
  // 'even' = barnet er her i partallsuker, 'odd' = oddetallsuker, null = ikke satt
  childWeekParity: null,
};

const ing = (name, amount, unit, category) => ({ name, amount, unit, category });

export const SEED_RECIPES = [
  {
    id: 'r-taco', name: 'Taco', servings: 4, minutes: 30, tags: ['fredag', 'barnevennlig'],
    ingredients: [
      ing('Kjøttdeig', 400, 'g', 'kjott'), ing('Tacokrydder', 1, 'pose', 'krydder'),
      ing('Tacolefser', 8, 'stk', 'brod'), ing('Isbergsalat', 1, 'stk', 'frukt'),
      ing('Tomat', 2, 'stk', 'frukt'), ing('Agurk', 1, 'stk', 'frukt'),
      ing('Revet ost', 150, 'g', 'meieri'), ing('Rømme', 1, 'beger', 'meieri'),
      ing('Tacosaus', 1, 'glass', 'hermetikk'), ing('Mais', 1, 'boks', 'hermetikk'),
    ],
    steps: 'Stek kjøttdeigen, tilsett krydder og vann. Kutt grønnsaker. Server.',
  },
  {
    id: 'r-laks', name: 'Ovnsbakt laks med poteter', servings: 4, minutes: 35, tags: ['fisk'],
    ingredients: [
      ing('Laksefilet', 600, 'g', 'kjott'), ing('Poteter', 1, 'kg', 'frukt'),
      ing('Brokkoli', 1, 'stk', 'frukt'), ing('Sitron', 1, 'stk', 'frukt'),
      ing('Smør', 50, 'g', 'meieri'),
    ],
    steps: 'Kok potetene. Bak laksen 15–18 min på 200 °C. Damp brokkolien.',
  },
  {
    id: 'r-pasta', name: 'Pasta bolognese', servings: 4, minutes: 30, tags: ['barnevennlig'],
    ingredients: [
      ing('Kjøttdeig', 400, 'g', 'kjott'), ing('Spagetti', 500, 'g', 'torr'),
      ing('Hakkede tomater', 2, 'boks', 'hermetikk'), ing('Løk', 1, 'stk', 'frukt'),
      ing('Hvitløk', 2, 'fedd', 'frukt'), ing('Parmesan', 50, 'g', 'meieri'),
    ],
    steps: 'Fres løk og hvitløk, brun kjøttdeigen, tilsett tomater og la småkoke. Kok pastaen.',
  },
  {
    id: 'r-kylling', name: 'Kyllingwok med ris', servings: 4, minutes: 25, tags: ['rask'],
    ingredients: [
      ing('Kyllingfilet', 500, 'g', 'kjott'), ing('Ris', 300, 'g', 'torr'),
      ing('Wokgrønnsaker', 1, 'pose', 'frys'), ing('Soyasaus', 1, 'flaske', 'hermetikk'),
    ],
    steps: 'Kok risen. Stek kyllingen i strimler, tilsett grønnsaker og soyasaus.',
  },
  {
    id: 'r-suppe', name: 'Tomatsuppe med egg', servings: 4, minutes: 20, tags: ['rask', 'vegetar'],
    ingredients: [
      ing('Hakkede tomater', 2, 'boks', 'hermetikk'), ing('Løk', 1, 'stk', 'frukt'),
      ing('Egg', 4, 'stk', 'meieri'), ing('Makaroni', 150, 'g', 'torr'),
      ing('Grønnsaksbuljong', 1, 'terning', 'krydder'),
    ],
    steps: 'Fres løk, tilsett tomater, buljong og vann. Kok makaroni i suppen. Server med kokte egg.',
  },
];
