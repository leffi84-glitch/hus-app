// Planløsning for 3D-modellen på forsiden. Mål i meter, sett ovenfra:
// x = mot høyre, y = nedover på tegningen. Hver etasje har rom, og hvert rom har enheter
// koblet til Home Assistant via entity_id (navnene avtales når Home Assistant er satt opp).
// MIDLERTIDIG: rommene under er eksempler til plantegningene kommer.

export const PLACES = [
  {
    // Rekkehus (endeleilighet). Mål lest fra arbeidstegningene for de tre etasjene.
    // y = 0 er veggen mot parkeringen, y øker mot hagen. Bredde 7,5 m.
    id: 'hjem',
    name: 'Huset',
    floors: [
      {
        name: '1. etg',
        rooms: [
          { id: 'sportsbod', name: 'Sportsbod', x: 0.1, y: 0.17, w: 2.26, d: 2.31, devices: [
            { type: 'lys', entity: 'light.sportsbod' },
          ] },
          { id: 'inngang', name: 'Inngang', x: 2.47, y: 0.17, w: 1.77, d: 2.31, devices: [
            { type: 'lys', entity: 'light.inngang' },
            { type: 'las', entity: 'lock.inngangsdor', name: 'Inngangsdør' },
          ] },
          { id: 'soverom3', name: 'Soverom 3', x: 4.35, y: 0.17, w: 3.04, d: 2.31, devices: [
            { type: 'lys', entity: 'light.soverom_3' },
            { type: 'ovn', entity: 'climate.soverom_3' },
            { type: 'temp', entity: 'sensor.soverom_3_temperatur' },
          ] },
          { id: 'bad', name: 'Bad', x: 0.1, y: 2.6, w: 2.26, d: 3.06, devices: [
            { type: 'lys', entity: 'light.bad' },
            { type: 'temp', entity: 'sensor.bad_temperatur' },
          ] },
          { id: 'gang', name: 'Gang', x: 2.47, y: 2.6, w: 4.92, d: 3.06, devices: [
            { type: 'lys', entity: 'light.gang' },
          ] },
          { id: 'hovedsoverom', name: 'Hovedsoverom', x: 0.1, y: 5.77, w: 4.14, d: 3.55, devices: [
            { type: 'lys', entity: 'light.hovedsoverom' },
            { type: 'ovn', entity: 'climate.hovedsoverom' },
            { type: 'temp', entity: 'sensor.hovedsoverom_temperatur' },
          ] },
          { id: 'soverom2', name: 'Soverom 2', x: 4.35, y: 5.77, w: 3.04, d: 3.55, devices: [
            { type: 'lys', entity: 'light.soverom_2' },
            { type: 'ovn', entity: 'climate.soverom_2' },
            { type: 'temp', entity: 'sensor.soverom_2_temperatur' },
          ] },
        ],
        // Utendørs på bakkeplan: parkering foran, hage med terrasse og bod (boden står ikke på tegningene).
        outside: [
          { kind: 'paving', x: 0, y: -5.8, w: 7.5, d: 5.7 },
          { kind: 'deck', x: 0, y: 9.45, w: 7.5, d: 3 },
          { kind: 'shed', name: 'Bod', x: 0.3, y: 12.6, w: 2.4, d: 4.2, h: 2.2 },
        ],
      },
      {
        name: '2. etg',
        rooms: [
          { id: 'stue', name: 'Stue', x: 0.1, y: 0.17, w: 3.68, d: 9.63, devices: [
            { type: 'lys', entity: 'light.stue' },
            { type: 'ovn', entity: 'climate.stue' },
            { type: 'temp', entity: 'sensor.stue_temperatur' },
          ] },
          { id: 'kjokken', name: 'Kjøkken', x: 3.78, y: 0.17, w: 3.61, d: 2.6, devices: [
            { type: 'lys', entity: 'light.kjokken' },
            { type: 'temp', entity: 'sensor.kjokken_temperatur' },
          ] },
          { id: 'gang2', name: 'Gang', x: 3.88, y: 2.89, w: 3.51, d: 3.1, devices: [
            { type: 'lys', entity: 'light.gang_2_etg' },
          ] },
          { id: 'wc', name: 'WC', x: 4.2, y: 6.06, w: 1.6, d: 1.21, devices: [
            { type: 'lys', entity: 'light.wc' },
          ] },
          { id: 'bod2', name: 'Bod', x: 5.9, y: 6.06, w: 1.49, d: 1.31, devices: [] },
          { id: 'balkong', name: 'Balkong', x: 4.2, y: 7.45, w: 3.19, d: 2.35, outdoor: true, devices: [] },
        ],
      },
      {
        name: '3. etg',
        rooms: [
          { id: 'tvstue', name: 'TV-stue', x: 3.9, y: 0.2, w: 3.49, d: 4.89, devices: [
            { type: 'lys', entity: 'light.tv_stue' },
            { type: 'ovn', entity: 'climate.tv_stue' },
            { type: 'temp', entity: 'sensor.tv_stue_temperatur' },
          ] },
          { id: 'terrasse', name: 'Takterrasse', x: 0.1, y: 6.22, w: 7.29, d: 3.7, outdoor: true, devices: [] },
          { id: 'terrasse2', name: '', x: 0.1, y: 0.2, w: 3.68, d: 6.02, outdoor: true, devices: [] },
        ],
      },
    ],
    // Elbilen lader på parkeringen foran huset.
    car: { x: 4.9, y: -5.3, entity: 'sensor.easee_status', name: 'Elbil' },
  },
  {
    id: 'roldal',
    name: 'Røldal',
    floors: [
      {
        name: 'Leiligheten',
        rooms: [
          { id: 'stue', name: 'Stue/kjøkken', x: 0, y: 0, w: 6, d: 5, devices: [
            { type: 'lys', entity: 'light.roldal_stue' },
            { type: 'ovn', entity: 'climate.roldal_stue' },
            { type: 'temp', entity: 'sensor.roldal_stue_temperatur' },
          ] },
          { id: 'soverom1', name: 'Soverom', x: 6, y: 0, w: 3, d: 3, devices: [
            { type: 'ovn', entity: 'climate.roldal_soverom' },
          ] },
          { id: 'soverom2', name: 'Soverom 2', x: 6, y: 3, w: 3, d: 3, devices: [
            { type: 'ovn', entity: 'climate.roldal_soverom2' },
          ] },
          { id: 'bad', name: 'Bad', x: 0, y: 5, w: 3, d: 2, devices: [
            { type: 'ovn', entity: 'climate.roldal_bad' },
            { type: 'temp', entity: 'sensor.roldal_bad_temperatur' },
          ] },
          { id: 'gang', name: 'Gang', x: 3, y: 5, w: 3, d: 2, devices: [] },
        ],
      },
    ],
  },
];
