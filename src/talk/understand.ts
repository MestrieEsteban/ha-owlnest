/**
 * talk/understand.ts — comprendre une phrase simple, sans intelligence artificielle.
 *
 * « Éteins tout en bas sauf la cuisine », « il fait combien dans la chambre ? »,
 * « montre-moi le garage ». En français et en anglais, sans réseau, tout de
 * suite. La carte n'agit que si elle a compris CHAQUE mot : « éteins le salon
 * dans dix minutes » n'éteint rien maintenant, la phrase part telle quelle chez
 * l'assistant de Home Assistant, qui sait peut-être.
 */
import { normalizeName, roomIn, roomTypeOf } from '../plan/rooms';
import type { LayerId } from '../layers/measures';
import type { MoodId } from '../moods/recipes';

export interface TalkRoom { key: string; name: string; /** `null` : une pièce de Home Assistant qui n'est pas dessinée. */ floor: number | null; also?: string[] }
export interface TalkThing { entity: string; name: string; also?: string[]; room: string | null; floor: number | null; cls?: string; on?: boolean }
/** `level` : 0 le rez-de-chaussée, 1 l'étage, −1 le sous-sol. */
export interface TalkFloor { index: number; name: string; level: number }
export interface TalkHome { rooms: TalkRoom[]; floors: TalkFloor[]; things: TalkThing[]; /** La pièce qu'on regarde. */ here: string | null }

export type Act = 'on' | 'off' | 'open' | 'close' | 'up' | 'down' | 'set' | 'lock' | 'unlock' | 'play' | 'pause' | 'mute' | 'start' | 'dock';
export type Kind = 'light' | 'cover' | 'garage' | 'plug' | 'climate' | 'tv' | 'music' | 'fan' | 'vacuum' | 'lock' | 'door' | 'window';
export type About = 'heat' | 'damp' | 'air' | 'power' | 'lights' | 'open' | 'who' | 'weather' | 'state' | 'battery' | 'news' | 'sun' | 'leaving' | 'help' | 'hello' | 'thanks';
export type See = 'room' | 'floor' | 'home' | 'visit' | 'replay' | 'autos' | 'moods' | 'christmas' | 'print' | LayerId;
export interface Place { rooms: string[]; floors: number[]; all: boolean }
export interface Color { rgb?: [number, number, number]; kelvin?: number }

export interface DoOrder { type: 'do'; act: Act; kind: Kind | null; entities: string[]; place: Place; value?: number; color?: Color }
export interface AskOrder {
  type: 'ask'; about: About; kind: Kind | null; entities: string[]; place: Place;
  /** « La plus froide » : une seule pièce répond. */
  most?: 'high' | 'low';
  /** « J'ai froid » : on propose d'y remédier. */
  feel?: 'cold' | 'hot';
  /** « Il va pleuvoir ? », « et demain ? » : les prévisions, pas le ciel du moment. */
  ahead?: 'soon' | 'tomorrow';
}
export interface SeeOrder { type: 'see'; what: See; place: Place; /** Une autre journée : combien de jours en arrière, et à partir de quelle heure. */ back?: number; hour?: number; mood?: MoodId }
export type Order = DoOrder | AskOrder | SeeOrder | { type: 'run'; entity: string } | { type: 'undo' };
export interface Which { order: DoOrder | SeeOrder; by: 'room' | 'thing'; options: { id: string; label: string }[] }
export interface Understood { orders: Order[]; /** Une phrase claire à qui il manque un mot : on propose de choisir. */ which?: Which }

export const say = (s: string) => new RegExp(`\\b(?:${s})\\b`);

/** Les mots de politesse et de liaison, qui ne changent rien à l'ordre. */
const POLITE = say(['s il (?:te|vous) plait', 'stp', 'svp', 'please', 'merci', 'thanks?(?: you)?', 'est ce que (?:tu|vous) (?:peux|pourrais|pouvez|pourriez)', '(?:peux|pourrais) tu', '(?:pouvez|pourriez) vous', 'tu (?:peux|pourrais)',
  'can you', 'could you', 'would you', 'will you', 'je (?:veux|voudrais)(?: que tu)?', 'j aimerais(?: que tu)?', 'i (?:want|would like)(?: you)? to', 'i d like(?: you)? to', '(?:il )?faut(?: que tu)?', 'dis(?: moi)?', 'tell me', 'hey', 'ok', 'okay', 'salut', 'bonjour', 'hello', 'hi', 'maintenant', 'tout de suite', 'right now', 'now', 'un peu', 'a bit', 'a little', 'juste', 'just', 'aussi', 'also', 'too', 'bien', 'well', 'encore'].join('|'));
const STOP = new Set(('le la les l un une des du de d au aux a en dans sur sous par pour avec et ou y ce cet cette ces ma mon mes ta ton tes sa son ses notre nos votre moi me m toi te t nous vous se s il elle ils elles on est sont etait ete ai as c ca cela ci qui que qu quoi quel quelle quels quelles '
  + 'the an of in at to on is are was were be been it its this that these those my our your and or i we you me us there here s d ll re do does did have has any some with for by from into').split(' '));

const ACTS: [Act, RegExp][] = [
  ['mute', say('coup\\w+ le son|muets?|mute|silence')],
  ['unlock', say('deverrouill\\w*|unlock')],
  ['lock', say('verrouill\\w*|lock|ferm\\w+ a cle')],
  ['pause', say('paus\\w*')],
  ['play', say('lecture|play|resume|reprend\\w*|remet\\w*')],
  ['off', say('etei[ngt]\\w*|coup(?:e|er|es|ez)|desactiv\\w+|arret\\w*|stopp?\\w*|turnoff|switchoff|shutoff|kill')],
  ['on', say('r?allum\\w+|r?activ(?:e|er|es|ez|ate)|turnon|switchon|puton|branch\\w+')],
  ['up', say('augment\\w+|plus (?:de|fort)|turnup|increase|brighter|louder|warmer|brighten')],
  ['down', say('diminu\\w+|redui\\w+|moins (?:de|fort)|turndown|decrease|dimmer|quieter|cooler')],
  ['open', say('r?ouvr\\w+|r?elev\\w+|lev(?:e|er|es|ez)|(?:re)?mont(?:e|er|es|ez)|open|raise')],
  ['close', say('(?:re)?ferm(?:e|er|es|ez|ent)|baiss\\w+|descend\\w*|close|shut|lower')],
  ['dock', say('rentr\\w+|(?:a|sur) (?:la|sa) base|dock')],
  ['start', say('lanc(?:e|er|es|ez)|demarr\\w+|start|run|clean|vacuum the|nettoi\\w*|passe[rsz]?(?= l aspirateur)')],
  ['set', say('met(?:s|t|tre|tez)?|regl\\w+|pass(?:e|er|es|ez)|chang\\w+|set|put|make')],
];
/** Ce qu'on peut aussi dire à une lampe ou au chauffage : monter, baisser. */
const LIFTED = say('(?:re)?mont(?:e|er|es|ez)|raise'), SUNK = say('baiss\\w+|descend\\w*|lower');

const KINDS: [Kind, RegExp][] = [
  ['garage', say('portes? (?:de |du )?garage|garage doors?|portails?|gates?')],
  ['light', say('lumieres?|lampes?|eclairages?|lights?|lamps?|lighting|ampoules?|bulbs?|plafonniers?|spots?|lampadaires?|luminosite|brightness')],
  ['cover', say('volets?|stores?|rideaux?|persiennes?|shutters?|blinds?|curtains?|shades?')],
  ['plug', say('prises?|plugs?|outlets?|sockets?')],
  ['climate', say('chauffages?|radiateurs?|thermostats?|clim(?:atisation|atiseur)?|heating|heaters?|radiators?|air conditioning|ac')],
  ['tv', say('teles?|tv|televis\\w+')],
  ['music', say('musiques?|enceintes?|haut parleurs?|music|speakers?|son|volume|sound|radio')],
  ['fan', say('ventilateurs?|ventilos?|vmc|fans?')],
  ['vacuum', say('aspirateurs?|aspi|robot(?: aspirateur)?|vacuum(?: cleaner)?|hoover|menage')],
  ['lock', say('serrures?|verrous?|locks?')],
  ['door', say('portes?|doors?')],
  ['window', say('fenetres?|windows?|baies?(?: vitrees?)?|velux')],
];

const ABOUT: [About, RegExp][] = [
  ['weather', say('meteo|(?:quel )?temps(?: fait il)?(?: dehors)?|weather(?: like)?|pleut|pleuvoir|pluie|parapluie|neige|neiger|rain(?:ing|y)?|snow(?:ing)?|umbrella')],
  ['heat', say('temperatures?|combien (?:il fait|fait il)|(?:il )?fait (?:il )?(?:combien|quelle|chaud|froid|bon)|fait il|degres?|how (?:warm|hot|cold)|warm|hot|cold|froid|chaud|gele|freezing|chilly|boiling')],
  ['damp', say('humidites?|humides?|humidity|humid|damp')],
  ['air', say('co2|qualite de l air|air quality|aerer|air(?! condition)')],
  ['power', say('consomm\\w+|conso|energies?|electricite|electricity|watts?|power|energy|consum\\w+|using')],
  ['battery', say('batteries?|piles?|battery')],
];
/** « La plus froide », « the warmest ». */
const PEAKS: [RegExp, About, 'high' | 'low'][] = [
  [say('plus (?:froide?s?|frais|fraiches?)|moins chaude?s?|coldest|coolest|chilliest'), 'heat', 'low'], [say('plus chaude?s?|moins froide?s?|warmest|hottest'), 'heat', 'high'],
  [say('plus humides?|most humid|dampest'), 'damp', 'high'], [say('plus (?:secs?|seches?)|driest'), 'damp', 'low'],
];
const TOMORROW = say('demain|tomorrow'), SOON = say('pleuvoir|neiger|parapluie|umbrella|will|going to|bientot|soon|tout a l heure|later|ce soir|tonight|cet apres midi|this afternoon');
const LAYER_OF: Partial<Record<About, LayerId>> = { heat: 'heat', damp: 'damp', air: 'air', power: 'power' };
const LAYERS: [LayerId, RegExp][] = [
  ['heat', say('chaleurs?|heat')], ['people', say('presences?|mouvements?|movements?|motion|presence')], ['open', say('ouvertures?|openings?')],
];

const SHOW = say('montr\\w+|affich\\w+|voir|vois|va|vas|vais|aller|allons|emmen\\w+|amen\\w+|zoom\\w*|regard\\w*|show|go|goto|take|bring|look|see|view');
const VISIT = say('visit\\w*|promen\\w+|marche[rsz]?|balad\\w+|guided? tour|tour|walk\\w*|entr(?:e|er|ons)|step into');
const REPLAY = say('rejou\\w+|revoi[rst]?|revois|replay|historique|history|qu est ce qui s est passe|qu est ce qu il s est passe|que s est il passe|il s est passe quoi|what happened|happened|rewind');
const AUTOS = say('automatisations?|automatismes?|automations?');
const WHOLE = say('toute la maison|la maison|vue d ensemble|whole house|entire house|the house|whole home|overview|toutes les pieces|every room');
const ALL = say('tout|toutes?|tous|partout|everything|everywhere|all');
const HERE = say('ici|cette piece|here|this room');
const EXCEPT = say('sauf|excepte|a part|a l exception (?:de|du|des)|mais pas|except(?: for)?|but not');
const UNDO = /^(?:annule\w*|undo|reviens? en arriere|defais|remets comme avant|remets? tout comme avant|put it back)$/;
const NEWS = /^(?:(?:est ce que )?(?:tout va|ca va|tout est ok|tout est en ordre|tout roule)(?: bien)?(?: a la maison| dans la maison| chez moi)?|quoi de (?:neuf|nouveau)(?: a la maison)?|rien a signaler|(?:il y a )?(?:un|des) (?:problemes?|soucis?|alertes?)(?: a la maison)?|is (?:everything|all) (?:ok|okay|fine|all ?right|good)(?: at home)?|(?:is )?(?:anything|something) wrong|any (?:problems?|alerts?|issues?)|what s (?:up|new)(?: at home)?)$/;
const PRINT = /^(?:(?:je veux |i want to )?(?:imprime[rz]?|3d print|print) (?:la|ma|notre|the|my|our) (?:maison|house|home)(?: (?:en|in) 3d)?)$/;
const HELLO = /^(?:(?:re)?bonjour|bonsoir|salut|coucou|hello|hi|hey|good (?:morning|evening))(?: (?:la )?(?:maison|house|home))?$/;
const THANKS = /^(?:(?:ok |super |parfait |great )?(?:merci|thanks?)(?: (?:you|beaucoup|bien|a toi|a vous|a lot|so much|la maison))*)$/;
const HELP = /^(?:aide(?: moi)?|help(?: me)?|(?:qu est ce que tu|que) (?:sais|peux) (?:tu )?(?:faire|dire|comprendre)|(?:tu )?(?:sais|peux) faire quoi|(?:qu est ce que je|que) (?:peux|puis) (?:je )?(?:te )?(?:demander|dire)|je (?:peux )?(?:te )?(?:demande|dis|demander|dire) quoi|what can (?:you do|i (?:say|ask(?: you)?)))$/;
/** On s'en va : ce qui est resté allumé ou ouvert. */
const LEAVING = /^(?:(?:je |on |nous )?(?:pars|part|partons|m en vais|s en va|nous en allons|sors|sort|sortons|quitte la maison)|on y va|j y vais|au revoir|a (?:plus tard|ce soir|demain|bientot|tout a l heure|toute a l heure)|i m (?:leaving|going out|off|heading out)|we re (?:leaving|going out|off)|(?:good ?)?bye(?: bye)?|see you(?: later| tonight| tomorrow)?)$/;
/** Des façons de le dire qui reviennent à un ordre tout simple. */
const SAME_AS: [RegExp, string][] = [
  [/^(?:il fait|c est|on est dans le) (?:trop |tres |vraiment |bien )?(?:sombre|noir)\b/, 'allume la lumiere'], [/^(?:on (?:n )?y voit rien|je (?:n )?y vois rien)\b/, 'allume la lumiere'], [/^it s (?:too |so |very )?dark\b/, 'turnon the light'],
  [/^eteins derriere (?:moi|nous)$/, 'eteins tout'], [/^(?:turnoff|switchoff) everything behind me$/, 'turnoff everything'],
];
/** Allumer « la déco de Noël » reste un ordre : ici, on parle de décorer. */
const DECORATE = /^(?:(?:je veux |on va |we |i want to |let s )?(?:decore[rsz]?|decorons|decorate)(?: (?:la|ma|the|my|our) (?:maison|house|home))?(?: (?:pour|for))? (?:noel|christmas|xmas)|(?:(?:montre|affiche|ouvre|mets|installe|show|open|put up) )?(?:moi )?(?:les |the )?(?:decorations|christmas decorations)(?: (?:de|pour) noel)?)$/;
const THEM = say('la|les|le|l|it|them');
/** Une condition, un délai, une répétition : pas pour ici. */
const LATER = say('dans \\d+|in \\d+|d ici|pendant \\d+|for \\d+|a \\d+ ?h(?:eures?)?\\d*|at \\d+|demain|tomorrow|ce soir|tonight|tous les (?:jours|soirs|matins)|chaque|every (?:day|night|morning|evening)|quand|when|si|if|jusqu a|until|apres|after|avant|before|\\d+ ?(?:min|minutes?|secondes?|seconds?|heures?|hours?)');

const COLORS: [RegExp, Color][] = [
  [say('blanc chaud|lumiere chaude|warm(?: white)?|chaude?s?'), { kelvin: 2700 }], [say('blanc froid|lumiere froide|cool(?: white)?|cold white|froide?s?'), { kelvin: 6000 }],
  [say('blanc(?:he)?s?|white|neutral'), { kelvin: 4000 }], [say('rouges?|red'), { rgb: [255, 30, 20] }], [say('oranges?'), { rgb: [255, 120, 10] }], [say('jaunes?|yellow'), { rgb: [255, 210, 30] }],
  [say('verte?s?|green'), { rgb: [40, 255, 70] }], [say('turquoises?|cyan'), { rgb: [20, 230, 210] }], [say('bleue?s?|blue'), { rgb: [30, 90, 255] }],
  [say('violette?s?|violet|mauves?|purple'), { rgb: [150, 40, 255] }], [say('roses?|pink'), { rgb: [255, 80, 170] }],
];

const domain = (id: string) => id.split('.')[0];
const plural = (w: string) => w.length > 3 && /[sx]$/.test(w);
const stem = (w: string) => (w.length > 3 ? w.replace(/[sx]$/, '') : w);

/** Une lettre de travers ne change pas un mot de cinq lettres ou plus. */
function near(a: string, b: string): boolean {
  if (stem(a) === stem(b)) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, off = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++off > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return off + (a.length - i) + (b.length - j) <= 1;
}

/** La phrase, sans accents ni ponctuation, mais avec ses nombres, ses % et ses degrés. */
export function plain(text: string): string {
  const s = text.replace(/(\d)[.,](\d)/g, '$1point$2').replace(/%/g, ' pourcent ').replace(/°\s*[cf]?\b|°/gi, ' degres ');
  return normalizeName(s).replace(/(\d)point(\d)/g, '$1.$2').replace(/\b(turn|switch|shut|put)\b((?: (?!turn|switch|shut|put)\S+)*?) (on|off|up|down)\b/g, '$1$3$2');
}

const EMPTY = (): Place => ({ rooms: [], floors: [], all: false });
export const words = (s: string) => normalizeName(s).split(' ').filter((w) => w && !STOP.has(w));

/** Une phrase qu'on grignote : ce qui est compris disparaît, ce qui reste est inconnu. */
export class Bite {
  constructor(public s: string) { this.s = ` ${s} `; }
  has(re: RegExp) { return re.test(this.s); }
  eat(re: RegExp): string | null {
    const m = re.exec(this.s);
    if (!m) return null;
    this.s = `${this.s.slice(0, m.index)} ${this.s.slice(m.index + m[0].length)}`;
    return m[0].trim();
  }
  eatAll(re: RegExp) { while (this.eat(re) !== null) { /* encore */ } }
  get left(): string[] { return this.s.split(' ').filter((w) => w && !STOP.has(w)); }
  /** Ces mots, dans cet ordre, à deux petits mots près. */
  eatWords(list: string[], exact: (w: string) => boolean = () => false): boolean {
    const all = this.s.split(' ');
    for (let i = 0; i < all.length; i++) {
      const at: number[] = [];
      let j = i;
      for (const w of list) {
        while (j < all.length && (at.length ? j <= at[at.length - 1] + 3 : j === i) && !(exact(w) ? all[j] === w : all[j] && near(all[j], w))) j++;
        if (j >= all.length || (at.length ? j > at[at.length - 1] + 3 : j !== i) || !(exact(w) ? all[j] === w : all[j] && near(all[j], w))) { at.length = 0; break; }
        at.push(j++);
      }
      if (at.length !== list.length || !at.length) continue;
      for (const k of at) all[k] = '';
      this.s = all.join(' ');
      return true;
    }
    return false;
  }
}

// ── Les lieux ───────────────────────────────────────────────────────────────

export function placesIn(p: Bite, home: TalkHome): { place: Place; which: TalkRoom[] | null; whole: boolean } {
  const place = EMPTY();
  const whole = p.eat(WHOLE) !== null;
  let which: TalkRoom[] | null = null;
  // Les étages d'abord : « l'étage », « en bas », et leur nom sur le plan.
  for (const f of [...home.floors].sort((a, b) => b.name.length - a.name.length)) if (words(f.name).length && home.floors.length > 1 && p.eatWords(words(f.name))) place.floors.push(f.index);
  const by = (re: RegExp, ok: (f: TalkFloor) => boolean) => { if (home.floors.length > 1 && home.floors.some(ok) && p.eat(re)) home.floors.filter(ok).forEach((f) => { if (!place.floors.includes(f.index)) place.floors.push(f.index); }); };
  by(say('en haut|a l etage|upstairs|premier(?: etage)?|1er(?: etage)?'), (f) => f.level > 0);
  by(say('au sous sol|sous sol|basement'), (f) => f.level < 0);
  by(say('en bas|rdc|rez de chaussee|downstairs|ground floor'), (f) => f.level === 0);
  if (home.here && p.eat(HERE)) place.rooms.push(home.here);
  // Le nom le plus long d'abord : « bureau d'Esteban » avant « bureau ».
  const named = home.rooms.flatMap((r) => [r.name, ...(r.also ?? [])].map((n) => ({ r, w: words(n) }))).filter((x) => x.w.length).sort((a, b) => b.w.length - a.w.length || Number(a.r.floor === null) - Number(b.r.floor === null));
  for (let again = true; again;) {
    again = false;
    for (const { r, w } of named) if (p.eatWords(w)) { if (!place.rooms.includes(r.key)) place.rooms.push(r.key); again = true; break; }
  }
  // Un autre mot pour la même pièce : « le séjour » pour un salon, « les chambres » pour toutes.
  for (let m = roomIn(p.s); m; m = roomIn(p.s)) {
    const word = m.word, many = plural(word.split(' ')[0]), all = home.rooms.filter((r) => r.floor !== null && roomTypeOf(r.name) === m!.type && !place.rooms.includes(r.key));
    if (!all.length || !p.eat(new RegExp(`\\b${word}\\b`))) break;
    if (all.length > 1 && !many) which = all; else all.forEach((r) => place.rooms.push(r.key));
  }
  return { place, which, whole };
}

export const inside = (t: TalkThing, place: Place) => place.all || (!place.rooms.length && !place.floors.length) || (t.room !== null && place.rooms.includes(t.room)) || (t.floor !== null && place.floors.includes(t.floor));

// ── Les appareils ───────────────────────────────────────────────────────────

const GATES = ['garage', 'gate', 'door'];
/** Un mot qui ne distingue pas un appareil d'un autre ; « lampadaire », si. */
const common = (w: string) => !/^(?:plafonnier|lampadaire|spot|ampoule|bulb)s?$/.test(w) && KINDS.some(([, re]) => new RegExp(`^${re.source}$`).test(w));
export function isKind(t: TalkThing, kind: Kind): boolean {
  const d = domain(t.entity), n = normalizeName(t.name);
  switch (kind) {
    case 'light': return d === 'light';
    case 'cover': return d === 'cover' && !GATES.includes(t.cls ?? '');
    case 'garage': return d === 'cover' && ['garage', 'gate'].includes(t.cls ?? '');
    case 'plug': return d === 'switch';
    case 'climate': return d === 'climate' || d === 'water_heater' || (d === 'switch' && /chauffage|radiateur|heater|heating/.test(n));
    case 'tv': return d === 'media_player' && (t.cls === 'tv' || /\b(tv|tele\w*|bravia|television|chromecast|shield)\b/.test(n));
    case 'music': return d === 'media_player' && t.cls !== 'tv';
    case 'fan': return d === 'fan';
    case 'vacuum': return d === 'vacuum';
    case 'lock': return d === 'lock';
    case 'door': return d === 'lock' || (d === 'cover' && GATES.includes(t.cls ?? '')) || (d === 'binary_sensor' && ['door', 'garage_door', 'opening'].includes(t.cls ?? ''));
    case 'window': return (d === 'binary_sensor' || d === 'cover') && t.cls === 'window';
  }
}

const CAN: Record<Act, string[]> = {
  on: ['light', 'switch', 'fan', 'input_boolean', 'media_player', 'climate', 'humidifier', 'siren', 'water_heater'], off: ['light', 'switch', 'fan', 'input_boolean', 'media_player', 'climate', 'humidifier', 'siren', 'water_heater'],
  open: ['cover', 'valve'], close: ['cover', 'valve'], up: ['light', 'climate', 'media_player', 'cover', 'fan'], down: ['light', 'climate', 'media_player', 'cover', 'fan'], set: ['light', 'climate', 'cover', 'fan', 'media_player', 'water_heater'],
  lock: ['lock'], unlock: ['lock'], play: ['media_player'], pause: ['media_player'], mute: ['media_player'], start: ['vacuum'], dock: ['vacuum'],
};
/** Sans plus de précision, « éteins » parle des lampes et « ferme » des volets. */
const USUAL: Partial<Record<Act, Kind>> = { on: 'light', off: 'light', open: 'cover', close: 'cover', set: 'light', up: 'light', down: 'light', play: 'music', pause: 'music', mute: 'music', start: 'vacuum', dock: 'vacuum', lock: 'lock', unlock: 'lock' };

/** Les appareils nommés dans la phrase : ceux dont elle dit le plus de mots. */
export function namedIn(p: Bite, home: TalkHome, ok: (t: TalkThing) => boolean): { things: TalkThing[]; tie: boolean } {
  const said = p.s.split(' ').filter((w) => w && !STOP.has(w)), roomNames = new Set(home.rooms.map((r) => normalizeName(r.name)));
  // Un nom de pièce ne désigne pas l'appareil : « éteins le salon » n'est pas « Téléviseur Salon ».
  const rw = home.rooms.flatMap((r) => words(r.name));
  let best: { t: TalkThing; hit: string[]; score: number }[] = [];
  for (const thing of home.things) {
    if (!ok(thing)) continue;
    for (const name of [thing.name, ...(thing.also ?? [])]) {
      // « Salon », pour une lampe du salon : c'est la pièce qu'on nomme.
      if (roomNames.has(normalizeName(name))) continue;
      const own = words(name), hit = own.filter((w) => said.some((x) => (common(w) ? x === w : near(x, w))));
      // Il faut au moins un mot bien à lui, ou son nom en entier.
      const special = hit.filter((w) => !common(w) && !rw.some((x) => near(x, w)));
      if (!hit.length || (!special.length && hit.length < own.length)) continue;
      const score = hit.length + special.length + hit.length / own.length;
      if (!best.length || score > best[0].score + 1e-9) best = [{ t: thing, hit, score }];
      else if (Math.abs(score - best[0].score) < 1e-9 && !best.some((b) => b.t === thing)) best.push({ t: thing, hit, score });
    }
  }
  return { things: best.map((b) => b.t), tie: best.length > 1 };
}

/** Efface de la phrase les mots du nom d'un appareil. */
function eatName(p: Bite, t: TalkThing) {
  const own = [t.name, ...(t.also ?? [])].flatMap(words);
  p.s = p.s.split(' ').map((w) => (w && own.some((x) => near(x, w)) ? '' : w)).join(' ');
}

// ── Une phrase ──────────────────────────────────────────────────────────────

/** « le salon et la cuisine » reste ensemble ; « éteins le salon et ferme les volets » fait deux ordres. */
function clauses(s: string): string[] {
  const out: string[] = [];
  for (const part of s.split(/ (?:et puis|puis|et|and then|and|then) /)) {
    const verb = [...ACTS.map(([, re]) => re), SHOW, REPLAY, VISIT].some((re) => re.test(` ${part} `));
    if (out.length && !verb) out[out.length - 1] += ` et ${part}`; else out.push(part);
  }
  return out;
}

export interface Memory { orders: Order[] }

/** Sans les mots de politesse ; `but` : ce qu'il faut garder quand même. */
export function politely(text: string, but?: RegExp): string {
  const kept = but?.exec(` ${text} `);
  if (kept) return [text.slice(0, Math.max(0, kept.index - 1)), kept[0], text.slice(kept.index - 1 + kept[0].length)].map((x, i) => (i === 1 ? x : politely(x))).filter(Boolean).join(' ');
  let s = ` ${text} `;
  for (let m = POLITE.exec(s); m; m = POLITE.exec(s)) s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`;
  return s.replace(/ +/g, ' ').trim();
}

export function understand(text: string, home: TalkHome, memory: Memory | null = null): Understood | null {
  const asked = /\?\s*$/.test(text.trim());
  const whole = plain(text).trim(), polite = HELLO.test(whole) ? 'hello' : THANKS.test(whole) ? 'thanks' : null;
  if (polite) return { orders: [{ type: 'ask', about: polite, kind: null, entities: [], place: EMPTY() }] };
  let s = politely(whole);
  if (!s) return null;
  if (UNDO.test(s)) return { orders: [{ type: 'undo' }] };
  const talk = ([[NEWS, 'news'], [HELP, 'help'], [LEAVING, 'leaving']] as [RegExp, About][]).find(([re]) => re.test(s) || re.test(whole))?.[1];
  if (talk && !sceneNamed(s, home)) return { orders: [{ type: 'ask', about: talk, kind: null, entities: [], place: EMPTY() }] };
  for (const [re, order] of SAME_AS) if (re.test(whole)) { s = whole.replace(re, order); break; }
  const scene = sceneNamed(s, home);
  if (scene) return { orders: [{ type: 'run', entity: scene }] };
  const orders: Order[] = [];
  for (const part of clauses(s)) {
    const one = clause(part, home, orders.length ? { orders } : memory, asked);
    if (!one) return null;
    orders.push(...one.orders);
    if (one.which) return { orders, which: one.which };
  }
  return orders.length ? { orders } : null;
}

const LAUNCH = say('lanc(?:e|er)|activ(?:e|er|ate)|met(?:s|tre)?|execut(?:e|er)|demarr(?:e|er)|joue[rz]?|run|start|set|play|turnon|scenes?|scripts?|ambiances?');
/** Une scène ou un script, dit par son nom entier. */
function sceneNamed(s: string, home: TalkHome): string | null {
  const strip = (x: string) => { let y = ` ${x} `; for (let m = LAUNCH.exec(y); m; m = LAUNCH.exec(y)) y = `${y.slice(0, m.index)} ${y.slice(m.index + m[0].length)}`; return y.split(' ').filter((w) => w && !STOP.has(w)).join(' '); };
  const full = words(s).join(' '), bare = strip(s);
  // « Mode cinéma » : un interrupteur qu'on a créé dans Home Assistant, dit par son nom.
  const toggle = home.things.find((t) => domain(t.entity) === 'input_boolean' && words(t.name).length > 1 && words(t.name).join(' ') === full);
  if (toggle) return toggle.entity;
  let found: string | null = null;
  for (const t of home.things) {
    if (!['scene', 'script'].includes(domain(t.entity))) continue;
    for (const n of [t.name, ...(t.also ?? [])]) {
      const w = words(n).join(' ');
      if (w && w === full) return t.entity;
      if (bare && strip(normalizeName(n)) === bare) found ??= t.entity;
    }
  }
  return found;
}

function clause(s: string, home: TalkHome, memory: Memory | null, asked: boolean): Understood | null {
  const cut = EXCEPT.exec(` ${s} `), main = new Bite(cut ? ` ${s} `.slice(0, cut.index) : s), but = cut ? new Bite(` ${s} `.slice(cut.index + cut[0].length)) : null;
  const p = main, first = p.s.trim();
  const starts = ACTS.some(([, re]) => new RegExp(`^${re.source}`).test(first));
  const state = say('allume\\w*|etei[ngt]\\w*|ouverte?s?|fermee?s?|verrouillee?s?|on|off|open|closed|shut|locked|unlocked');
  // « la lumière est allumée ? », « qu'est-ce qui est ouvert » : on demande, on ne commande pas.
  const wonder = say('est ce qu?e?|y a t il|il y a|qu est ce qui|qu est ce que|quelles?|quels?|combien|qui|ou|is|are|what|whats|which|who|where|how|did|any|reste|restee?s?').test(first) && !starts;
  const asks = wonder || (asked && !starts) || (!starts && /\b(?:est|sont|is|are) /.test(first) && state.test(first));

  // « Et la cuisine ? » : la même chose, ailleurs.
  const same = memory?.orders.filter((o): o is DoOrder | AskOrder => o.type === 'do' || o.type === 'ask').pop();
  if (same && !starts) {
    const q = new Bite(first), found = placesIn(q, home);
    q.eatAll(say('what about|how about|pareil|idem|la meme chose|same|meme chose'));
    if (!q.left.length && !found.which && (found.place.rooms.length || found.place.floors.length)) {
      if (same.type === 'ask') return { orders: [{ ...same, entities: [], place: found.place }] };
      const group = same.kind ?? USUAL[same.act] ?? 'light', mine = home.things.filter((t) => isKind(t, group) && CAN[same.act].includes(domain(t.entity)) && inside(t, found.place));
      return mine.length ? { orders: [{ ...same, kind: group, place: found.place, entities: mine.map((t) => t.entity) }] } : null;
    }
  }

  // ── Regarder autrement ────────────────────────────────────────────────────
  if (p.has(FORESEE)) return aheadOf(p, home);
  if (p.has(REPLAY) || (asks && /\b(?:passe|happen\w*)\b/.test(first))) return replayOf(p, home);
  const show = p.eat(SHOW) !== null;
  if (p.has(AUTOS) && (show || p.left.length <= 1)) { p.eat(AUTOS); return p.left.length ? null : { orders: [{ type: 'see', what: 'autos', place: EMPTY() }] }; }
  if (!asks && p.has(VISIT)) {
    p.eatAll(VISIT);
    const { place, which } = placesIn(p, home);
    p.eatAll(say('fais|faire|make|guide|a pied|on foot|around|through'));
    return p.left.length ? null : seeIn({ type: 'see', what: 'visit', place }, which);
  }
  if (PRINT.test(first)) return { orders: [{ type: 'see', what: 'print', place: EMPTY() }] };
  if (DECORATE.test(first)) return { orders: [{ type: 'see', what: 'christmas', place: EMPTY() }] };
  const mood = asks ? null : moodOf(first, home);
  if (mood) return mood;
  if (show && !asks) {
    p.eatAll(say('(?:en|in) 3d'));
    // « Montre-moi hier » : c'est revoir. « Montre-moi demain » : c'est voir avant l'heure ; la météo de demain, elle, se dit.
    if (p.has(PAST)) return replayOf(p, home);
    if (p.has(COMING) && !p.has(WEATHER)) return aheadOf(p, home);
    if (p.has(SKY)) return question(p, home, true);
    const layer = LAYERS.find(([, re]) => p.eat(re) !== null)?.[0] ?? LAYER_OF[ABOUT.find(([a, re]) => LAYER_OF[a] && p.eat(re) !== null)?.[0] ?? 'who'];
    const { place, which, whole } = placesIn(p, home);
    if (p.left.length) return null;
    if (layer) return { orders: [{ type: 'see', what: layer, place }] };
    if (which) return seeIn({ type: 'see', what: 'room', place }, which);
    if (place.rooms.length) return { orders: [{ type: 'see', what: 'room', place }] };
    if (place.floors.length) return { orders: [{ type: 'see', what: 'floor', place }] };
    return whole ? { orders: [{ type: 'see', what: 'home', place }] } : null;
  }

  // ── Demander ──────────────────────────────────────────────────────────────
  if (asks || (!starts && ABOUT.some(([, re]) => p.has(re)) && !p.has(ACTS[ACTS.length - 1][1]))) return question(p, home, asks);

  return command(p, but, home, memory);
}

const MOOD = say('ambiances?|atmospheres?|moods?|mode|lumieres?|eclairages?|lights?|lighting');
const MOOD_NAMES: [MoodId, RegExp][] = [
  ['cozy', say('cosy|cozy|cocooning|chaleureuses?|tamisees?|douces?|warm|soft')], ['cinema', say('cinema|cine|films?|movies?')], ['read', say('lecture|lire|reading')],
  ['focus', say('travail|concentration|focus|work')], ['sunset', say('coucher de soleil|sunset')], ['aurora', say('aurores? boreales?|aurore|aurora|northern lights')],
  ['party', say('fete|party|disco')], ['night', say('veilleuse|night ?light|nuit|night')], ['christmas', say('noel|christmas|xmas')], ['halloween', say('halloween')],
];
/** « Une ambiance cosy dans le salon » : on la montre dans la maison, on n'allume rien. */
function moodOf(s: string, home: TalkHome): Understood | null {
  const p = new Bite(s), named = MOOD_NAMES.find(([, re]) => p.eat(re) !== null)?.[0], said = p.eat(MOOD) !== null;
  if (!said && !(named && !p.left.length)) return null;
  if (!named && !/\b(?:ambiance|atmosphere|mood)s?\b/.test(s)) return null;
  const { place, which } = placesIn(p, home);
  p.eatAll(say('mets|mettre|fais|faire|essai\\w*|essay\\w*|montre\\w*|set|make|try|show|open|ouvre|voir|see'));
  return p.left.length ? null : seeIn({ type: 'see', what: 'moods', place, ...(named ? { mood: named } : {}) }, which);
}

/** « La chambre », quand il y en a trois : on demande laquelle. */
const seeIn = (order: SeeOrder, which: TalkRoom[] | null): Understood => (which ? { orders: [], which: { order, by: 'room', options: which.slice(0, 8).map((r) => ({ id: r.key, label: r.name })) } } : { orders: [order] });

const PAST = say('hier|yesterday|cette nuit|la nuit derniere|last night|ce matin|this morning');
function replayOf(p: Bite, home: TalkHome): Understood | null {
  p.eatAll(REPLAY);
  let back = 0, hour: number | undefined;
  if (p.eat(say('avant hier'))) back = 2;
  else if (p.eat(say('hier soir|yesterday evening'))) { back = 1; hour = 18; }
  else if (p.eat(say('cette nuit|la nuit derniere|last night|la nuit'))) { back = 0; hour = 23; }
  else if (p.eat(say('hier matin|yesterday morning'))) { back = 1; hour = 6; }
  else if (p.eat(say('hier|yesterday'))) back = 1;
  else if (p.eat(say('ce matin|this morning'))) hour = 6;
  else if (p.eat(say('cet apres midi|this afternoon'))) hour = 13;
  const h = /\b(?:a|at|vers|around)?\s*(\d{1,2}) ?h(?:eures?)?(?: ?\d+)?\b/.exec(p.s);
  if (h && Number(h[1]) < 24) { hour = Number(h[1]); p.s = p.s.replace(h[0], ' '); }
  placesIn(p, home);
  p.eatAll(say('la journee|journee|les dernieres 24 h(?:eures)?|les 24 dernieres h(?:eures)?|the day|my day|last 24 hours|pendant mon absence|quand j etais pas la|while i was (?:away|out|gone)|passe|today|aujourd hui|s est|happened'));
  return p.left.length ? null : { orders: [{ type: 'see', what: 'replay', place: EMPTY(), back, ...(hour === undefined ? {} : { hour }) }] };
}

/** Ce qui vient : « montre-moi demain », « qu'est-ce qui va se passer cette nuit ? ». */
const FORESEE = say('(?:qu est ce qui|qu est ce qu il|que|ce qui|ce qu il|il|quoi) (?:va|vas|doit)(?: t)?(?: il)?(?: se)? (?:passer|arriver)|va(?: t)?(?: il)? se passer|(?:a quoi|comment) (?:va |vas )?(?:ressembler|ressemblera|sera)|(?:les )?prochaines (?:24 )?h(?:eures)?|(?:les )?24 prochaines h(?:eures)?|what (?:will|is going to|s going to|is about to) happen|what (?:will|is) (?:my |the )?(?:home|house|place) (?:be like|look like|going to be like|going to look like)|next 24 h(?:ours)?|look ahead');
const COMING = say('demain|tomorrow|ce soir|tonight|this evening|cet apres midi|this afternoon'), SKY = say('meteo|weather|previsions?|forecast'), WEATHER = say('meteo|weather|temps|pluie|rain|neige|snow|temperatures?|previsions?|forecast');
function aheadOf(p: Bite, home: TalkHome): Understood | null {
  p.eatAll(FORESEE);
  let back = -1, hour: number | undefined;
  const at = (re: string, b: number, h?: number) => { if (p.eat(say(re)) === null) return false; back = b; hour = h; return true; };
  void (at('demain matin|tomorrow morning', -2, 7) || at('demain midi|tomorrow (?:noon|at noon)', -2, 12) || at('demain apres midi|tomorrow afternoon', -2, 14) || at('demain soir|tomorrow (?:evening|night)', -2, 19)
    || at('demain|tomorrow', -2) || at('ce soir|this evening|tonight', -1, 19) || at('cette nuit|la nuit|during the night', -1, 23) || at('cet apres midi|this afternoon', -1, 14));
  const h = /\b(?:a|at|vers|around)?\s*(\d{1,2}) ?h(?:eures?)?(?: ?\d+)?\b/.exec(p.s);
  if (h && Number(h[1]) < 24) { hour = Number(h[1]); p.s = p.s.replace(h[0], ' '); }
  placesIn(p, home);
  p.eatAll(say('la journee|journee|the day|my day|(?:my|the) (?:home|house|place)|maison|chez moi|a la maison|at home|look like|be like|passer|arriver|happen'));
  return p.left.length ? null : { orders: [{ type: 'see', what: 'replay', place: EMPTY(), back, ...(hour === undefined ? {} : { hour }) }] };
}

function question(p: Bite, home: TalkHome, asks: boolean): Understood | null {
  const make = (about: About, place: Place, entities: string[] = [], kind: Kind | null = null, more: Partial<AskOrder> = {}): Understood => ({ orders: [{ type: 'ask', about, kind, entities, place, ...more }] });
  const all0 = p.s, where = /(?:^| )(?:ou (?:est|sont|c est|se trouvent?)|c est ou|est ou|where)\b/.test(all0);
  // « À quelle heure se couche le soleil ? »
  if (/\b(?:quelle heure|quand|when|what time)\b/.test(all0) && p.has(say('soleil|sun|sunset|sunrise|nuit|dark'))) {
    const q = new Bite(all0.trim());
    q.eatAll(say('a quelle heure|quelle heure|quand|when|what time|does|will|soleil|sunset|sunrise|sun|couche\\w*|coucher|leve\\w*|lever|sets?|rises?|nuit|tombe\\w*|fait|fera|get|dark|aujourd hui|today|ce soir|tonight|demain|tomorrow'));
    return q.left.length ? null : make('sun', EMPTY());
  }
  p.eatAll(say('depuis (?:quand|combien de temps)|since when|(?:for )?how long(?: has| have)?|qu est ce qui|qu est ce que|est ce qu?e?|y a t il|il y a|quelles?|quels?|combien de|combien d|combien(?= (?:on|je|nous|la|ca))|how many|what s|whats|what|which|is there|are there|how much|tell'));
  if (p.eat(say('(?:il y a )?quelqu un|anyone|anybody|personnes?|people|du monde|qui|who')) || where) {
    const person = home.things.filter((t) => domain(t.entity) === 'person' && words(t.name).length && p.eatWords(words(t.name)));
    p.eatAll(say('ou|where|maison|chez|home|house|la|present\\w*|rentre\\w*|absent\\w*'));
    // « Où est le garage ? » : on y va.
    if (where && !person.length && !p.has(PEAKS[0][0]) && !p.has(PEAKS[1][0])) {
      const q = new Bite(all0.trim()), { place, which } = placesIn(q, home);
      q.eatAll(say('ou|where|trouvent?'));
      if (!q.left.length && (which || place.rooms.length || place.floors.length)) return seeIn({ type: 'see', what: which || place.rooms.length ? 'room' : 'floor', place }, which);
    }
    if (!p.left.length) return make('who', EMPTY(), person.map((t) => t.entity));
    if (person.length) return null;
  }
  const peak = PEAKS.find(([re]) => p.eat(re) !== null), ahead = p.has(TOMORROW) ? 'tomorrow' : p.has(SOON) ? 'soon' : null;
  const about = peak?.[1] ?? ABOUT.find(([, re]) => p.eat(re) !== null)?.[0];
  if (about) {
    p.eatAll(ABOUT.find(([a]) => a === about)![1]);
    const most = peak?.[2] ?? (about === 'power' && p.has(say('plus|most')) ? 'high' : about === 'heat' && /\b(?:ou|where)\b/.test(all0) ? (/froid|cold/.test(all0) ? 'low' : /chaud|warm|hot/.test(all0) ? 'high' : null) : null);
    const outside = p.eat(say('dehors|outside|a l exterieur')) !== null;
    if (ahead) { p.eatAll(TOMORROW); p.eatAll(SOON); }
    if (most) p.eatAll(say('pieces?|rooms?|endroits?|coins?|places?'));
    const { place, which } = placesIn(p, home);
    p.eatAll(say('trop|tres|vraiment|assez|too|very|so|really|quite|propre|clean|good|bad|bon|bonne|mauvais|sain|j|je|prends?|prendre|prenne|besoin|need|take|should|fera|going|le plus|la plus|most|beaucoup|on|je|nous|ca|dehors|outside|interieur|inside|faibles?|low|vides?|empty|a changer|actuelle\\w*|current|niveau|level|taux|fait|il|like|much|et|dedans|gourmands?|electrique|tout|partout|today|aujourd hui'));
    if (which) which.forEach((r) => place.rooms.push(r.key));
    if (p.left.length) return null;
    // « Il fait combien dehors ? », « il fera froid demain ? » : c'est la météo.
    if (about === 'weather' || (about === 'heat' && (outside || ahead) && !place.rooms.length)) return make('weather', EMPTY(), [], null, ahead ? { ahead } : {});
    const feel = about === 'heat' && !asks && !most ? (/\b(?:froid|gele|cold|freezing|chilly)\b/.test(all0) ? 'cold' : /\b(?:chaud|hot|warm|boiling)\b/.test(all0) ? 'hot' : null) : null;
    return make(about, place, [], null, { ...(most ? { most } : {}), ...(feel ? { feel } : {}) });
  }
  // Un état : allumé, ouvert… d'un appareil, d'une pièce, de la maison.
  const lit = p.eat(say('r?allume\\w*|etein\\w*|on|off|marche|running|lit')) !== null, open = !lit && p.eat(say('ouverte?s?|fermee?s?|ferme|verrouillee?s?|open|closed|shut|locked|unlocked')) !== null;
  p.eatAll(say('allume\\w*|etei\\w*|ouverte?s?|fermee?s?|open|closed|encore|still|reste|restee?s?|left|j|je|laiss\\w*|oubli\\w*|forg[eo]t\\w*|leave|quelque chose|something|anything'));
  const fits = lit ? CAN.on : open ? ['cover', 'valve', 'lock', 'binary_sensor'] : null;
  const things = namedIn(p, home, (t) => (fits ? fits.includes(domain(t.entity)) : !['scene', 'script', 'person'].includes(domain(t.entity))));
  const before = p.s, kind = KINDS.find(([, re]) => p.eat(re) !== null)?.[0] ?? null;
  const { place, which } = placesIn(p, home);
  p.eatAll(ALL);
  // « La porte d'entrée », en toutes lettres : on répond pour elle seule.
  const whole = things.things.length === 1 && kind !== 'cover' && words(things.things[0].name).every((w) => before.split(' ').some((x) => near(x, w))) && (kind !== 'light' || words(things.things[0].name).some((w) => !common(w) && !home.rooms.some((r) => words(r.name).some((x) => near(x, w)))));
  if (!p.left.length && !which && !whole) {
    if (kind === 'light' || (lit && !kind)) return make('lights', place);
    if ((kind === null && open) || kind === 'door' || kind === 'window' || kind === 'cover' || kind === 'garage' || kind === 'lock') {
      return make('open', place, [], kind);
    }
    if (kind) { const all = home.things.filter((t) => isKind(t, kind) && inside(t, place)); return all.length ? make('state', place, all.slice(0, 6).map((t) => t.entity), kind) : null; }
  }
  if (!things.things.length || (!lit && !open && !asks)) return null;
  p.s = before;
  things.things.forEach((t) => eatName(p, t));
  const at = placesIn(p, home).place;
  p.eatAll(ALL);
  const kept = things.things.filter((t) => inside(t, at));
  return p.left.length || !kept.length ? null : make('state', at, kept.slice(0, 6).map((t) => t.entity));
}

function command(p: Bite, but: Bite | null, home: TalkHome, memory: Memory | null): Understood | null {
  if (p.has(LATER) || but?.has(LATER)) return null;
  const last = memory?.orders.filter((o): o is DoOrder => o.type === 'do').pop() ?? null;
  // Les valeurs : 30 %, à moitié, 20 degrés, en bleu.
  let value: number | undefined, color: Color | undefined, degrees = false;
  const pct = /\b(\d+(?:\.\d+)?) ?(?:pourcent|pour cent|percent)\b/.exec(p.s);
  if (pct) { value = Math.min(100, Number(pct[1])); p.s = p.s.replace(pct[0], ' '); }
  const deg = !pct && /\b(\d+(?:\.\d+)?) ?(?:degres?|degrees?|celsius|fahrenheit)\b/.exec(p.s);
  if (deg) { value = Number(deg[1]); degrees = true; p.s = p.s.replace(deg[0], ' '); }
  if (value === undefined) {
    if (p.eat(say('a moitie|moitie|half(?:way)?'))) value = 50;
    else if (p.eat(say('a fond|(?:au )?max(?:imum)?|a pleine puissance|full(?: brightness| power)?'))) value = 100;
    else if (p.eat(say('(?:au )?min(?:imum)?'))) value = 5;
  }
  const soft = p.eat(say('tamis\\w+|douce?|doucement|dim|soft(?:ly)?')) !== null;
  if (soft && value === undefined) value = 25;

  const rise = p.has(LIFTED), sink = p.has(SUNK), loud = !last && p.has(say('(?:plus|moins) fort|louder|quieter'));
  let act: Act | null = null;
  for (const [a, re] of ACTS) if (p.eat(re) !== null) { p.eatAll(re); if (!act || act === 'set') act = a; }
  // Un appareil par son nom, ou un genre d'appareil dans un lieu.
  const can = (t: TalkThing) => (act ? CAN[act].includes(domain(t.entity)) : true) && !['scene', 'script', 'person'].includes(domain(t.entity));
  // « Moins fort », sans rien avant : ce qui joue.
  const whole = p.s, named = namedIn(p, home, can), kind = KINDS.find(([, re]) => p.eat(re) !== null)?.[0] ?? (loud && home.things.some((t) => t.on && domain(t.entity) === 'media_player') ? 'music' : null);
  const many = kind ? !!KINDS.find(([k]) => k === kind)![1].exec(whole)?.[0].split(' ').some(plural) || say('tous|toutes|all|les').test(whole) : false;
  if (kind) p.eatAll(KINDS.find(([k]) => k === kind)![1]);
  for (const [re, c] of COLORS) if (!color && (kind === 'light' || kind === null) && p.eat(re) !== null) color = c;
  const spot = placesIn(p, home), all = p.eat(ALL) !== null || spot.whole;
  p.eatAll(ALL);
  if (all && !spot.place.rooms.length && !spot.place.floors.length) spot.place.all = true;
  const left = p.left;

  if (!act) {
    // « 30 % », « en bleu » : la même chose, autrement.
    if (value !== undefined || color) act = 'set'; else return null;
  }
  // « Monte le chauffage », « baisse la lumière » : le verbe dépend de ce qu'on règle.
  const about: Kind | null = kind ?? (last && !named.things.length && !spot.place.rooms.length && !spot.place.floors.length && !all ? last.kind : null);
  if (rise && act === 'open' && about && about !== 'cover' && about !== 'garage') act = 'up';
  if (sink && act === 'close' && about && about !== 'cover' && about !== 'garage') act = 'down';
  if ((act === 'on' || act === 'up' || act === 'down') && value !== undefined && !degrees) act = 'set';
  if (color && (act === 'on' || act === 'set')) act = 'set';
  if (act === 'set' && value === undefined && !color) act = kind === 'music' || kind === 'tv' ? (kind === 'tv' ? 'on' : 'play') : kind === 'light' ? 'on' : null;
  if (act === 'start' && kind !== 'vacuum' && !named.things.length) act = kind === 'music' ? 'play' : kind ? 'on' : null;
  if (act === 'off' && kind === 'vacuum') act = 'dock';
  if (act === 'on' && kind === 'vacuum') act = 'start';
  if (act === 'off' && kind === 'music') act = 'pause';
  if ((act === 'open' || act === 'close') && value !== undefined && !degrees) act = 'set';
  if (!act) return null;
  // « Mets le salon à 20 » : à vingt degrés, pas à vingt pour cent.
  const group: Kind | null = degrees ? 'climate' : kind ?? (value !== undefined && last?.kind && !spot.place.rooms.length ? last.kind : null) ?? USUAL[act] ?? null;
  const order = (entities: string[], k: Kind | null, place: Place): DoOrder => ({ type: 'do', act: act!, kind: k, entities, place, ...(value === undefined ? {} : { value }), ...(color ? { color } : {}) });

  // Ce qu'on laisse de côté : « sauf la cuisine », « sauf le lampadaire ».
  const spare = new Set<string>();
  for (const part of but ? but.s.split(/ (?:et|and|ni|nor|or) /) : []) {
    const b = new Bite(part.trim()), n = namedIn(b, home, can);
    if (n.things.length && !placesIn(new Bite(part), home).place.rooms.length) n.things.forEach((t) => { spare.add(t.entity); eatName(b, t); });
    else {
      const at = placesIn(b, home);
      if (at.which || (!at.place.rooms.length && !at.place.floors.length)) return null;
      home.things.filter((t) => inside(t, at.place)).forEach((t) => spare.add(t.entity));
    }
    KINDS.forEach(([, re]) => b.eatAll(re));
    if (b.left.length) return null;
  }
  const kept = (list: TalkThing[]) => list.filter((t) => !spare.has(t.entity) && CAN[act!].includes(domain(t.entity)));

  // Par son nom : tous les mots doivent être les siens, ou dire où il est.
  if (named.things.length && !degrees) {
    const q = new Bite(whole);
    named.things.forEach((t) => eatName(q, t));
    KINDS.forEach(([, re]) => q.eatAll(re));
    COLORS.forEach(([re]) => q.eatAll(re));
    const at = placesIn(q, home), mine = kept(named.things.filter((t) => inside(t, at.place)));
    q.eatAll(ALL);
    const distinct = named.things.some((t) => words(t.name).some((w) => !common(w) && !home.rooms.some((r) => words(r.name).some((x) => near(x, w))) && whole.split(' ').some((x) => near(x, w))));
    const exact = !many && named.things.length === 1;
    if (!q.left.length && !at.which && mine.length && (distinct || exact)) {
      if (mine.length === 1 || all || many) return { orders: [order(mine.map((t) => t.entity), kindOf(mine[0]), at.place)] };
      const near1 = home.here ? mine.filter((t) => t.room === home.here) : [];
      if (near1.length === 1) return { orders: [order([near1[0].entity], kindOf(near1[0]), at.place)] };
      return { orders: [], which: { order: order([], kindOf(mine[0]), at.place), by: 'thing', options: mine.slice(0, 6).map((t) => ({ id: t.entity, label: t.name })) } };
    }
  }
  if (left.length || !group) return null;
  // « Ouvre le garage » parle de sa porte ; « ouvre tout » laisse le garage fermé.
  const gate = kind === null && (act === 'open' || act === 'close') && spot.place.rooms.length === 1 && !all;
  const pool = kept(home.things.filter((t) => isKind(t, group) || (group === 'music' && (kind === null || VOLUME.includes(act!)) && isKind(t, 'tv')) || (gate && domain(t.entity) === 'cover')));
  if (spot.which) {
    const rooms = spot.which.filter((r) => pool.some((t) => t.room === r.key));
    if (rooms.length === 1) spot.place.rooms.push(rooms[0].key);
    else return rooms.length ? { orders: [], which: { order: order([], group, spot.place), by: 'room', options: rooms.map((r) => ({ id: r.key, label: r.name })) } } : null;
  }
  const somewhere = spot.place.rooms.length || spot.place.floors.length || spot.place.all;
  if (somewhere) { const mine = pool.filter((t) => inside(t, spot.place)); return mine.length ? { orders: [order(mine.map((t) => t.entity), group, spot.place)] } : null; }
  // « Rallume-la », « plus fort » : ce dont on vient de parler.
  if (!kind && last && (THEM.test(whole) || !whole.trim() || ['up', 'down', 'set', 'on', 'off', 'open', 'close', 'pause', 'play'].includes(act))) {
    const mine = last.entities.filter((id) => CAN[act!].includes(domain(id)) && !spare.has(id));
    if (mine.length) return { orders: [order(mine, last.kind, last.place)] };
  }
  if (many) return pool.length ? { orders: [order(pool.map((t) => t.entity), group, { ...EMPTY(), all: true })] } : null;
  const near1 = home.here ? pool.filter((t) => t.room === home.here) : [];
  if (near1.length) return { orders: [order(near1.map((t) => t.entity), group, { ...EMPTY(), rooms: [home.here!] })] };
  // Éteindre sans dire où : ce qui est allumé.
  const live = act === 'off' || act === 'down' || act === 'pause' || act === 'mute' || (group === 'music' && VOLUME.includes(act)) ? pool.filter((t) => t.on) : pool, use = live.length ? live : pool;
  if (!use.length) return null;
  const rooms = home.rooms.filter((r) => use.some((t) => t.room === r.key));
  if (use.length === 1 || (rooms.length === 1 && use.every((t) => t.room === rooms[0].key))) return { orders: [order(use.map((t) => t.entity), group, { ...EMPTY(), rooms: rooms.map((r) => r.key) })] };
  if (!kind && !['pause', 'play', 'mute', 'on', 'off'].includes(act)) return null;
  return rooms.length > 1
    ? { orders: [], which: { order: order([], group, EMPTY()), by: 'room', options: rooms.slice(0, 8).map((r) => ({ id: r.key, label: r.name })) } }
    : { orders: [], which: { order: order([], group, EMPTY()), by: 'thing', options: use.slice(0, 6).map((t) => ({ id: t.entity, label: t.name })) } };
}

/** Le son se règle aussi sur la télé. */
const VOLUME: Act[] = ['up', 'down', 'mute', 'set'];
const kindOf = (t: TalkThing): Kind | null => KINDS.map(([k]) => k).find((k) => isKind(t, k)) ?? null;

/** Le choix fait : l'ordre complet. */
export function chosen(w: Which, id: string, home: TalkHome): DoOrder | SeeOrder {
  const { order } = w, place: Place = { ...order.place, rooms: [...order.place.rooms, id] };
  if (order.type === 'see') return { ...order, place };
  if (w.by === 'thing') return { ...order, entities: [id] };
  return { ...order, place, entities: home.things.filter((t) => t.room !== null && place.rooms.includes(t.room) && (!order.kind || isKind(t, order.kind)) && CAN[order.act].includes(domain(t.entity))).map((t) => t.entity) };
}
