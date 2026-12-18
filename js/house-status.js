// Henter status for husmodellen. Home Assistant (på NAS-en) skal skrive status til Supabase,
// samling «hjem_status», én rad per enhet. Til det er klart brukes testdataene under.
// Bytt ut getStatus() når ekte data finnes; resten av appen trenger ikke endres.

const now = () => new Date().toISOString();
const row = (sted, rom, type, entity_id, tilstand, verdi = null) => ({ sted, rom, type, entity_id, tilstand, verdi, oppdatert: now() });

export function testStatus() {
  return [
    row('hjem', 'stue', 'lys', 'light.stue', 'on'),
    row('hjem', 'stue', 'ovn', 'climate.stue', 'heating', 900),
    row('hjem', 'stue', 'temp', 'sensor.stue_temperatur', null, 21.4),
    row('hjem', 'kjokken', 'lys', 'light.kjokken', 'on'),
    row('hjem', 'kjokken', 'temp', 'sensor.kjokken_temperatur', null, 22.1),
    row('hjem', 'bad', 'lys', 'light.bad', 'off'),
    row('hjem', 'bad', 'ovn', 'climate.bad', 'heating', 600),
    row('hjem', 'bad', 'temp', 'sensor.bad_temperatur', null, 23.8),
    row('hjem', 'vaskerom', 'lys', 'light.vaskerom', 'off'),
    row('hjem', 'vaskerom', 'ovn', 'climate.vaskerom', 'idle', 0),
    row('hjem', 'gang', 'lys', 'light.gang', 'on'),
    row('hjem', 'gang', 'las', 'lock.inngangsdor', 'locked'),
    row('hjem', 'soverom', 'lys', 'light.soverom', 'off'),
    row('hjem', 'soverom', 'ovn', 'climate.soverom', 'idle', 0),
    row('hjem', 'soverom', 'temp', 'sensor.soverom_temperatur', null, 18.2),
    row('hjem', 'leah', 'lys', 'light.leah', 'on'),
    row('hjem', 'leah', 'ovn', 'climate.leah', 'heating', 400),
    row('hjem', 'leah', 'temp', 'sensor.leah_temperatur', null, 20.5),
    row('hjem', 'kontor', 'lys', 'light.kontor', 'off'),
    row('hjem', 'kontor', 'ovn', 'climate.kontor', 'idle', 0),
    row('hjem', 'kontor', 'temp', 'sensor.kontor_temperatur', null, 19.6),
    row('hjem', null, 'elbil', 'sensor.easee_status', 'lader', 7200),
    row('roldal', 'stue', 'lys', 'light.roldal_stue', 'off'),
    row('roldal', 'stue', 'ovn', 'climate.roldal_stue', 'heating', 800),
    row('roldal', 'stue', 'temp', 'sensor.roldal_stue_temperatur', null, 12.0),
    row('roldal', 'soverom1', 'ovn', 'climate.roldal_soverom', 'idle', 0),
    row('roldal', 'soverom2', 'ovn', 'climate.roldal_soverom2', 'idle', 0),
    row('roldal', 'bad', 'ovn', 'climate.roldal_bad', 'heating', 400),
    row('roldal', 'bad', 'temp', 'sensor.roldal_bad_temperatur', null, 15.5),
  ];
}

// Gir { rows, test } for et sted. test = true betyr at det er eksempeldata.
export async function getStatus(sted) {
  return { rows: testStatus().filter((r) => r.sted === sted), test: true };
}
