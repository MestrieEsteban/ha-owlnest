import test from 'node:test';
import assert from 'node:assert/strict';
import { chosen, plain, understand } from './understand.mjs';

const T = (entity, name, room = null, floor = null, more = {}) => ({ entity, name, room, floor, ...more });
const home = {
  here: null,
  floors: [{ index: 0, name: 'RDC', level: 0 }, { index: 1, name: 'Sous-sol', level: -1 }, { index: 2, name: 'Étage', level: 1 }],
  rooms: [
    { key: '0:s', name: 'Salon', floor: 0 }, { key: '0:c', name: 'Cuisine', floor: 0 }, { key: '0:m', name: 'Salle à manger', floor: 0 }, { key: '0:e', name: 'Entrée', floor: 0 },
    { key: '1:g', name: 'Garage', floor: 1 }, { key: '1:v', name: 'Cave', floor: 1 },
    { key: '2:a', name: 'Chambre', floor: 2 }, { key: '2:e', name: 'Bureau Esteban', floor: 2 }, { key: '2:i', name: 'Bureau Cindie', floor: 2 }, { key: '2:b', name: 'Salle de bain', floor: 2 },
  ],
  things: [
    T('light.salon', 'Salon', '0:s', 0, { on: true }), T('light.lampadaire', 'Lampadaire', '0:s', 0), T('light.plafonnier_salon', 'Plafonnier salon', '0:s', 0), T('light.plafonnier_entree', 'Plafonnier Entrée', '0:e', 0),
    T('light.ampoule', 'Ampoule salle à manger', '0:m', 0), T('light.cuisine', 'Lumière cuisine', '0:c', 0, { on: true }), T('light.chevet', 'Lampe de chevet', '2:a', 2), T('light.bureau_e', 'Bandeau led', '2:e', 2), T('light.bureau_c', 'Lampe Cindie', '2:i', 2),
    T('cover.salon', 'Volet salon', '0:s', 0), T('cover.balcon', 'Volet balcon', '0:s', 0), T('cover.cuisine', 'Volet cuisine', '0:c', 0), T('cover.garage', 'Porte du garage', '1:g', 1, { cls: 'garage' }),
    T('climate.salon', 'Thermostat salon', '0:s', 0), T('climate.chambre', 'Radiateur chambre', '2:a', 2),
    T('media_player.tv', 'Téléviseur Salon', '0:s', 0, { cls: 'tv' }), T('media_player.cast', 'Téléviseur Salon', '0:e', 0), T('media_player.cuisine', 'Enceinte cuisine', '0:c', 0, { cls: 'speaker' }),
    T('switch.sapin', 'Sapin de Noël', '0:s', 0), T('switch.guirlande', 'Guirlande', '0:s', 0), T('switch.guirlande_escalier', 'Guirlande escalier', '0:e', 0), T('switch.lave', 'Lave-linge Prise', '1:v', 1),
    T('lock.entree', 'Serrure entrée', '0:e', 0), T('vacuum.robot', 'Dobby', '0:c', 0), T('input_boolean.cinema', 'Mode cinéma'), T('binary_sensor.porte', 'Porte d’entrée', '0:e', 0, { cls: 'door' }),
    T('scene.cosy', 'Cosy'), T('scene.tv', 'Ambiance TV'), T('script.nuit', 'Bonne nuit'), T('script.volets', 'Fermer tous les volets'), T('person.esteban', 'Esteban'), T('person.cindie', 'Cindie'),
  ],
};
/** Une réponse courte à lire : « off light.salon light.cuisine ». */
function read(r) {
  if (!r) return null;
  const one = (o) => {
    const place = o.place ? [...o.place.rooms, ...o.place.floors.map((f) => `#${f}`), ...(o.place.all ? ['*'] : [])].join(' ') : '';
    if (o.type === 'run') return `run ${o.entity}`;
    if (o.type === 'undo') return 'undo';
    if (o.type === 'see') return `see ${o.what}${place ? ` ${place}` : ''}${o.back ? ` -${o.back}` : ''}${o.hour === undefined ? '' : ` ${o.hour}h`}${o.mood ? ` ${o.mood}` : ''}`;
    if (o.type === 'ask') return `ask ${o.about}${place ? ` ${place}` : ''}${o.entities.length ? ` ${o.entities.map((e) => e.split('.')[1]).join(' ')}` : ''}${[o.most, o.feel, o.ahead].filter(Boolean).map((x) => ` ${x}`).join('')}`;
    return `${o.act}${o.value === undefined ? '' : ` ${o.value}`}${o.color ? ` ${o.color.kelvin ?? o.color.rgb.join('/')}` : ''} ${o.entities.map((e) => e.split('.')[1]).join(' ')}`;
  };
  return [...r.orders.map(one), ...(r.which ? [`which ${r.which.by} ${r.which.options.map((o) => o.label).join('|')}`] : [])].join(' ; ');
}
const table = (rows, h = home, memory = null) => { const bad = []; for (const [said, want] of rows) { const got = read(understand(said, h, memory)); if (got !== want) bad.push(`« ${said} »\n     attendu : ${want}\n     compris : ${got}`); } assert.equal(bad.length, 0, `\n${bad.join('\n')}`); };

const LIGHTS = 'salon lampadaire plafonnier_salon plafonnier_entree ampoule cuisine chevet bureau_e bureau_c';
test('commander : une lampe, une pièce, un étage, la maison', () => table([
  ['éteins le salon', 'off salon lampadaire plafonnier_salon'],
  ['Éteint la lumière du salon s’il te plaît', 'off salon lampadaire plafonnier_salon'],
  ['peux-tu éteindre le salon et la cuisine ?', 'off salon lampadaire plafonnier_salon cuisine'],
  ['allume le lampadaire', 'on lampadaire'],
  ['allume la lampe de chevet', 'on chevet'],
  ['allume le plafonnier de l’entrée', 'on plafonnier_entree'],
  ['allume le plafonnier', 'which thing Plafonnier salon|Plafonnier Entrée'],
  ['allume l’ampoule de la salle à manger', 'on ampoule'],
  ['éteins tout', `off ${LIGHTS}`],
  ['tout éteindre', `off ${LIGHTS}`],
  ['éteins toutes les lumières en bas', 'off salon lampadaire plafonnier_salon plafonnier_entree ampoule cuisine'],
  ['allume l’étage', 'on chevet bureau_e bureau_c'],
  ['éteins tout sauf le salon', 'off plafonnier_entree ampoule cuisine chevet bureau_e bureau_c'],
  ['éteins toutes les lampes sauf le lampadaire et la lampe de chevet', 'off salon plafonnier_salon plafonnier_entree ampoule cuisine bureau_e bureau_c'],
  ['éteins tout sauf la chambre et le bureau de Cindie', 'off salon lampadaire plafonnier_salon plafonnier_entree ampoule cuisine bureau_e'],
  ['allume les lumières du bureau', 'which room Bureau Esteban|Bureau Cindie'],
  ['allume la chambre et la cuisine', 'on cuisine chevet'],
  ['éteins tout sauf le lampadaire', `off ${LIGHTS.replace(' lampadaire', '')}`],
  ['allume le bureau d’Esteban', 'on bureau_e'],
  ['allume le sapin', 'on sapin'],
  ['allume la guirlande', 'on guirlande'],
  ['allume la guirlande de l’escalier', 'on guirlande_escalier'],
  ['turn off the living room', 'off salon lampadaire plafonnier_salon'],
  ['turn the kitchen lights off please', 'off cuisine'],
  ['switch on the bedside lamp', 'on chevet'],
  ['turn on the lights in the dining room and the kitchen', 'on ampoule cuisine'],
  ['turn off all the lights downstairs', 'off salon lampadaire plafonnier_salon plafonnier_entree ampoule cuisine'],
]));

test('régler : une intensité, une couleur, des degrés', () => table([
  ['mets le salon à 30 %', 'set 30 salon lampadaire plafonnier_salon'],
  ['tamise la lumière du salon', 'set 25 salon lampadaire plafonnier_salon'],
  ['mets la lumière du salon en bleu', 'set 30/90/255 salon lampadaire plafonnier_salon'],
  ['mets le lampadaire en blanc chaud', 'set 2700 lampadaire'],
  ['allume la cuisine à fond', 'set 100 cuisine'],
  ['mets le salon à 20 degrés', 'set 20 salon'],
  ['mets la chambre à 19,5°', 'set 19.5 chambre'],
  ['monte le chauffage du salon', 'up salon'],
  ['baisse la lumière de la cuisine', 'down cuisine'],
  ['baisse les volets du salon', 'close salon balcon'],
  ['ouvre le volet de la cuisine', 'open cuisine'],
  ['ferme le volet du salon', 'close salon'],
  ['ouvre les volets du salon à 50 %', 'set 50 salon balcon'],
  ['ouvre tous les volets', 'open salon balcon cuisine'],
  ['set the living room to 21 degrees', 'set 21 salon'],
  ['dim the kitchen', 'set 25 cuisine'],
]));

test('le reste de la maison', () => table([
  ['ouvre le garage', 'open garage'], ['ferme la porte du garage', 'close garage'],
  ['verrouille l’entrée', 'lock entree'], ['déverrouille la porte d’entrée', 'unlock entree'],
  ['mets la télé du salon en pause', 'pause tv'], ['mets de la musique dans la cuisine', 'play cuisine'], ['ouvre tout', 'open salon balcon cuisine'], ['éteins la télé du salon', 'off tv'], ['coupe le son de la télé du salon', 'mute tv'],
  ['lance l’aspirateur', 'start robot'], ['passe l’aspirateur', 'start robot'], ['lance Dobby', 'start robot'],
  ['bonne nuit', 'run script.nuit'], ['lance la scène cosy', 'run scene.cosy'], ['ambiance TV', 'run scene.tv'], ['active le mode cinéma', 'on cinema'], ['mode cinéma', 'run input_boolean.cinema'],
  ['fermer tous les volets', 'run script.volets'], ['ferme tous les volets', 'close salon balcon cuisine'],
  ['annule', 'undo'], ['undo', 'undo'], ['éteins derrière moi', `off ${LIGHTS}`], ['baisse le son', 'which room Salon|Cuisine|Entrée'],
  ['éteins le salon et ferme les volets de la cuisine', 'off salon lampadaire plafonnier_salon ; close cuisine'],
]));

test('demander', () => table([
  ['il fait combien dans la chambre ?', 'ask heat 2:a'], ['Quelle est la température du salon ?', 'ask heat 0:s'], ['quelle température fait-il ?', 'ask heat'], ['température cuisine', 'ask heat 0:c'],
  ['how warm is the bedroom?', 'ask heat 2:a'], ['humidité de la cave', 'ask damp 1:v'], ['il fait froid dans la chambre', 'ask heat 2:a cold'],
  ['quelles lumières sont allumées ?', 'ask lights'], ['est-ce que la lumière de la cuisine est allumée ?', 'ask lights 0:c'], ['qu’est-ce qui est allumé en haut ?', 'ask lights #2'],
  ['qu’est-ce qui est ouvert ?', 'ask open'], ['tout est fermé ?', 'ask open'], ['est-ce que les fenêtres sont fermées ?', 'ask open'],
  ['la porte d’entrée est fermée ?', 'ask state porte'], ['is the front door locked?', null],
  ['qui est à la maison ?', 'ask who'], ['où est Cindie ?', 'ask who cindie'], ['who is home?', 'ask who'],
  ['qu’est-ce qui consomme le plus ?', 'ask power high'], ['combien on consomme ?', 'ask power'], ['quel temps fait-il ?', 'ask weather'], ['météo', 'ask weather'],
  ['quelles piles sont faibles ?', 'ask battery'], ['tout va bien ?', 'ask news'], ['quoi de neuf à la maison ?', 'ask news'], ['Is everything ok?', 'ask news'], ['what’s up?', 'ask news'], ['le lampadaire est allumé ?', 'ask state lampadaire'],
]));

test('demander autrement : la plus froide, la pluie à venir, avant de partir', () => table([
  ['où fait-il le plus froid ?', 'ask heat low'], ['quelle est la pièce la plus froide ?', 'ask heat low'], ['quelle pièce est la plus chaude ?', 'ask heat high'], ['il fait froid où ?', 'ask heat low'], ['quelle est la pièce la plus humide ?', 'ask damp high'],
  ['where is it the coldest?', 'ask heat low'], ['which room is the warmest?', 'ask heat high'],
  ['j’ai froid', 'ask heat cold'], ['j’ai trop chaud dans le salon', 'ask heat 0:s hot'], ['il fait trop chaud dans la chambre', 'ask heat 2:a hot'], ['it’s too hot in the bedroom', 'ask heat 2:a hot'],
  ['est-ce qu’il pleut ?', 'ask weather'], ['il va pleuvoir ?', 'ask weather soon'], ['faut-il un parapluie ?', 'ask weather soon'], ['will it rain?', 'ask weather soon'], ['do I need an umbrella?', 'ask weather soon'], ['quel temps demain ?', 'ask weather tomorrow'], ['météo de demain', 'ask weather tomorrow'], ['il fera froid demain ?', 'ask weather tomorrow'],
  ['il fait combien dehors ?', 'ask weather'], ['quelle température fait-il dehors ?', 'ask weather'],
  ['à quelle heure se couche le soleil ?', 'ask sun'], ['when does the sun set?', 'ask sun'], ['il fait nuit à quelle heure ?', 'ask sun'],
  ['combien de lumières sont allumées ?', 'ask lights'], ['est-ce que j’ai laissé une lumière allumée ?', 'ask lights'], ['j’ai oublié d’éteindre quelque chose ?', 'ask lights'], ['did I leave a light on?', 'ask lights'],
  ['depuis quand la porte d’entrée est ouverte ?', 'ask state porte'], ['l’air est bon ?', 'ask air'], ['is the air ok?', 'ask air'],
  ['je pars', 'ask leaving'], ['on y va', 'ask leaving'], ['I’m leaving', 'ask leaving'], ['aide', 'ask help'], ['que sais-tu faire ?', 'ask help'], ['what can you do?', 'ask help'], ['merci', 'ask thanks'], ['bonjour', 'ask hello'],
]));

test('regarder', () => table([
  ['montre-moi la cuisine', 'see room 0:c'], ['va dans le garage', 'see room 1:g'], ['où est le garage ?', 'see room 1:g'], ['c’est où la cave ?', 'see room 1:v'], ['montre-moi où est la salle de bain', 'see room 2:b'], ['where is the bathroom?', 'see room 2:b'], ['montre le salon en 3D', 'see room 0:s'], ['montre-moi l’air', 'see air'], ['montre-moi hier', 'see replay -1'], ['show me yesterday', 'see replay -1'], ['show me the bedroom', 'see room 2:a'], ['montre l’étage', 'see floor #2'], ['montre toute la maison', 'see home'],
  ['fais-moi visiter', 'see visit'], ['visite la chambre', 'see visit 2:a'], ['montre la chaleur', 'see heat'], ['montre-moi la température', 'see heat'], ['affiche les mouvements', 'see people'], ['montre la consommation', 'see power'],
  ['montre-moi demain', 'see replay --2'], ['montre-moi la maison demain matin', 'see replay --2 7h'], ['qu’est-ce qui va se passer cette nuit ?', 'see replay --1 23h'], ['que va-t-il se passer ce soir ?', 'see replay --1 19h'],
  ['à quoi ressemblera la maison demain à 8 h ?', 'see replay --2 8h'], ['les prochaines 24 heures', 'see replay --1'], ['show me tomorrow morning', 'see replay --2 7h'], ['what will happen tonight?', 'see replay --1 19h'], ['what will my home look like tomorrow?', 'see replay --2'],
  ['quel temps demain ?', 'ask weather tomorrow'], ['montre-moi la météo de demain', 'ask weather tomorrow'], ['montre-moi la météo', 'ask weather'],
  ['qu’est-ce qui s’est passé hier soir ?', 'see replay -1 18h'], ['rejoue la journée', 'see replay'], ['revois cette nuit', 'see replay 23h'], ['what happened yesterday?', 'see replay -1'], ['que s’est-il passé à 15 h ?', 'see replay 15h'],
  ['montre les automatisations', 'see autos'],
  ['une ambiance cinéma dans le salon', 'see moods 0:s cinema'], ['mets une lumière douce dans la chambre', 'see moods 2:a cozy'], ['ambiances', 'see moods'], ['ambiance de Noël', 'see moods christmas'], ['aurore boréale', 'see moods aurora'],
  ['a cosy mood in the bedroom', 'see moods 2:a cozy'], ['movie lights in the living room', 'see moods 0:s cinema'], ['allume une ambiance cosy dans la cave à vin', null],
  ['imprime ma maison en 3D', 'see print'], ['3D print my home', 'see print'], ['imprime le salon', null],
  ['décore la maison pour Noël', 'see christmas'], ['montre-moi les décorations de Noël', 'see christmas'], ['decorate the house for Christmas', 'see christmas'], ['décore le salon en bleu', null], ['allume les décorations de Noël', null],
]));

test('ce qui n’est pas compris mot pour mot part chez l’assistant : rien ne s’éteint par erreur', () => table([
  'éteins le salon dans 10 minutes', 'éteins la lumière du salon à 22h', 'allume le salon quand je rentre', 'éteins le salon demain matin', 'n’éteins pas le salon', 'éteins le chat', 'allume le sapin de la voisine',
  'raconte-moi une blague', 'ajoute du lait à la liste de courses', 'mets un minuteur de 10 minutes', 'pourquoi le salon est froid ?', 'quelle heure est-il ?', 'si la porte est ouverte éteins le chauffage', 'turn off the lights in ten minutes', '', '???',
].map((x) => [x, null])));

test('la suite d’une conversation', () => {
  const first = understand('allume le salon', home);
  table([
    ['et la cuisine ?', 'on cuisine'], ['éteins-les', 'off salon lampadaire plafonnier_salon'], ['éteins', 'off salon lampadaire plafonnier_salon'], ['à 30 %', 'set 30 salon lampadaire plafonnier_salon'], ['en rouge', 'set 255/30/20 salon lampadaire plafonnier_salon'], ['plus fort', 'up salon lampadaire plafonnier_salon'], ['un peu moins fort', 'down salon lampadaire plafonnier_salon'],
  ], home, first);
});

test('quand il manque un mot : la pièce qu’on regarde, ou un choix', () => {
  table([['éteins la lumière', 'which room Salon|Cuisine']]);
  table([['allume la lumière', 'on chevet'], ['allume', 'on chevet'], ['il fait sombre', 'on chevet'], ['it’s too dark', 'on chevet'], ['ouvre le volet', 'which room Salon|Cuisine']], { ...home, here: '2:a' });
  // Une télé qui joue : « moins fort » parle d'elle.
  table([['moins fort', 'down tv'], ['plus fort', 'up tv']], { ...home, things: home.things.map((t) => (t.entity === 'media_player.tv' ? { ...t, on: true } : t)) });
  const r = understand('éteins la lumière', home);
  assert.deepEqual(chosen(r.which, '0:c', home).entities, ['light.cuisine']);
  const t = understand('allume le plafonnier', home);
  assert.deepEqual(chosen(t.which, 'light.plafonnier_salon', home).entities, ['light.plafonnier_salon']);
  // Regarder une pièce demande la même chose, et rien d'autre ne bouge.
  const DESKS = 'which room Bureau Esteban|Bureau Cindie';
  table([['montre le bureau', DESKS], ['où est le bureau ?', DESKS], ['visite le bureau', DESKS], ['une ambiance cosy dans le bureau', DESKS], ['montre-moi la chaleur du bureau', 'see heat'], ['montre le bureau du voisin', null]]);
  const s = understand('une ambiance cosy dans le bureau', home);
  assert.deepEqual(chosen(s.which, s.which.options[1].id, home), { ...s.which.order, place: { rooms: [s.which.options[1].id], floors: [], all: false } });
});

test('la phrase mise à plat garde ses nombres', () => {
  assert.equal(plain('Mets à 19,5° et 30%'), 'mets a 19.5 degres et 30 pourcent');
  assert.equal(plain('Turn the lights off'), 'turnoff the lights');
});
