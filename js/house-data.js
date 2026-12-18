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
          { id: 'gjesterom', name: 'Gjesterom', x: 4.35, y: 0.17, w: 3.04, d: 2.31, devices: [
            { type: 'lys', entity: 'light.gjesterom' },
            { type: 'ovn', entity: 'climate.gjesterom', name: 'Mill-ovn' },
            { type: 'temp', entity: 'sensor.gjesterom_temperatur' },
          ] },
          { id: 'bad', name: 'Bad', x: 0.1, y: 2.6, w: 2.26, d: 3.06, devices: [
            { type: 'lys', entity: 'light.bad' },
            // Varmekabler: skal få Mill-termostat (ikke byttet ennå).
            { type: 'gulvvarme', entity: 'climate.bad', name: 'Varmekabler' },
            { type: 'temp', entity: 'sensor.bad_temperatur' },
          ] },
          { id: 'gang', name: 'Gang', x: 2.47, y: 2.6, w: 4.92, d: 3.06, devices: [
            { type: 'lys', entity: 'light.gang' },
            { type: 'gulvvarme', entity: 'climate.gang', name: 'Varmekabler' },
          ] },
          { id: 'hovedsoverom', name: 'Hovedsoverom', x: 0.1, y: 5.77, w: 4.14, d: 3.55, devices: [
            { type: 'lys', entity: 'light.hovedsoverom' },
          ] },
          { id: 'barnerom', name: 'Barnerom', child: true, x: 4.35, y: 5.77, w: 3.04, d: 3.55, devices: [
            { type: 'lys', entity: 'light.barnerom' },
            { type: 'ovn', entity: 'climate.barnerom', name: 'Mill-ovn' },
            { type: 'temp', entity: 'sensor.barnerom_temperatur' },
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
          // Åpen løsning: stue og kjøkken er ett L-formet rom. Varmepumpen er ikke smart, så den er ikke med.
          { id: 'stue', name: 'Stue/kjøkken', x: 0.1, y: 0.17, w: 3.68, d: 9.63, parts: [{ x: 3.78, y: 0.17, w: 3.61, d: 2.6 }], devices: [
            { type: 'lys', entity: 'light.stue', name: 'Takspotter' },
            { type: 'lys', entity: 'light.kjokken', name: 'Kjøkkenlys' },
          ] },
          { id: 'gang2', name: 'Gang', x: 3.88, y: 2.89, w: 3.51, d: 3.1, devices: [
            { type: 'lys', entity: 'light.gang_2_etg' },
          ] },
          { id: 'wc', name: 'WC', x: 4.2, y: 6.06, w: 1.6, d: 1.21, devices: [
            { type: 'lys', entity: 'light.wc' },
          ] },
          { id: 'bod2', name: 'Bod', x: 5.9, y: 6.06, w: 1.49, d: 1.31, devices: [] },
          { id: 'balkong', name: 'Balkong', x: 4.2, y: 7.45, w: 3.19, d: 2.35, outdoor: true, devices: [
            { type: 'lys', entity: 'light.balkong_1', name: 'Hue-spot 1' },
            { type: 'lys', entity: 'light.balkong_2', name: 'Hue-spot 2' },
          ] },
        ],
      },
      {
        name: '3. etg',
        rooms: [
          { id: 'kontor', name: 'Kontor', x: 3.9, y: 0.2, w: 3.49, d: 4.89, devices: [
            { type: 'lys', entity: 'light.kontor' },
            { type: 'ovn', entity: 'climate.kontor', name: 'Mill-ovn' },
            { type: 'temp', entity: 'sensor.kontor_temperatur' },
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
