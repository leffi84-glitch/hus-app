// Planløsning for 3D-modellen på forsiden. Mål i meter, sett ovenfra:
// x = mot høyre, y = nedover på tegningen. Hver etasje har rom, og hvert rom har enheter
// koblet til Home Assistant via entity_id (navnene avtales når Home Assistant er satt opp).
// MIDLERTIDIG: rommene under er eksempler til plantegningene kommer.

export const PLACES = [
  {
    id: 'hjem',
    name: 'Huset',
    floors: [
      {
        name: '1. etg',
        rooms: [
          { id: 'vaskerom', name: 'Vaskerom', x: 0, y: 0, w: 3, d: 4, devices: [
            { type: 'lys', entity: 'light.vaskerom' },
            { type: 'ovn', entity: 'climate.vaskerom' },
          ] },
          { id: 'kjokken', name: 'Kjøkken', x: 3, y: 0, w: 4, d: 4, devices: [
            { type: 'lys', entity: 'light.kjokken' },
            { type: 'temp', entity: 'sensor.kjokken_temperatur' },
          ] },
          { id: 'stue', name: 'Stue', x: 7, y: 0, w: 5, d: 8, devices: [
            { type: 'lys', entity: 'light.stue' },
            { type: 'ovn', entity: 'climate.stue' },
            { type: 'temp', entity: 'sensor.stue_temperatur' },
          ] },
          { id: 'bad', name: 'Bad', x: 0, y: 4, w: 3, d: 4, devices: [
            { type: 'lys', entity: 'light.bad' },
            { type: 'ovn', entity: 'climate.bad' },
            { type: 'temp', entity: 'sensor.bad_temperatur' },
          ] },
          { id: 'gang', name: 'Gang', x: 3, y: 4, w: 4, d: 4, devices: [
            { type: 'lys', entity: 'light.gang' },
            { type: 'las', entity: 'lock.inngangsdor', name: 'Inngangsdør' },
          ] },
        ],
      },
      {
        name: '2. etg',
        rooms: [
          { id: 'soverom', name: 'Soverom', x: 0, y: 0, w: 5, d: 4, devices: [
            { type: 'lys', entity: 'light.soverom' },
            { type: 'ovn', entity: 'climate.soverom' },
            { type: 'temp', entity: 'sensor.soverom_temperatur' },
          ] },
          { id: 'leah', name: 'Leahs rom', x: 0, y: 4, w: 5, d: 4, devices: [
            { type: 'lys', entity: 'light.leah' },
            { type: 'ovn', entity: 'climate.leah' },
            { type: 'temp', entity: 'sensor.leah_temperatur' },
          ] },
          { id: 'gang2', name: 'Gang', x: 5, y: 0, w: 3, d: 4, devices: [
            { type: 'lys', entity: 'light.gang_oppe' },
          ] },
          { id: 'bad2', name: 'Bad', x: 5, y: 4, w: 3, d: 4, devices: [
            { type: 'lys', entity: 'light.bad_oppe' },
            { type: 'ovn', entity: 'climate.bad_oppe' },
          ] },
          { id: 'kontor', name: 'Kontor', x: 8, y: 0, w: 4, d: 8, devices: [
            { type: 'lys', entity: 'light.kontor' },
            { type: 'ovn', entity: 'climate.kontor' },
            { type: 'temp', entity: 'sensor.kontor_temperatur' },
          ] },
        ],
      },
    ],
    // Elbilen står ute på oppkjørselen.
    car: { x: 13, y: 1.5, entity: 'sensor.easee_status', name: 'Elbil' },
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
