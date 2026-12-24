/**
 * talk/whenever.ts — « quand la porte d'entrée s'ouvre, allume l'entrée ».
 *
 * Une phrase qui parle de plus tard devient une automatisation, sans
 * intelligence artificielle : un déclencheur (un appareil, une heure, le soleil,
 * les allées et venues), une action comprise comme les autres ordres, et les
 * mots qui la limitent (« en semaine », « s'il n'y a personne »).
 *
 * Rien n'est créé ici : la phrase comprise s'ouvre dans « Automatisations », où
 * on la relit dans la maison avant de l'accepter. Un seul mot inconnu, et la
 * phrase part chez l'assistant : mieux vaut ne rien proposer que proposer à côté.
 */
import type { Only, Recipe, ThenKind, WhenKind } from '../auto/recipe';
import { canUndo, sensible, thensFor, whensFor } from '../auto/recipe';
import { roomTypeOf } from '../plan/rooms';
import { Bite, chosen, inside, isKind, namedIn, placesIn, plain, politely, say, understand, words, type DoOrder, type Kind, type TalkHome, type TalkThing } from './understand';

interface State { state: string; attributes?: Record<string, unknown> }
type States = Record<string, State | undefined>;
type When = Recipe['when'];

const domain = (id: string) => id.split('.')[0];

/** Ce qui annonce un déclencheur. « Si » aussi : « si la fenêtre s'ouvre, coupe le chauffage ». */
const LINK = '(?:quand|lorsqu e?|lorsque|lorsqu|des qu e?|des que|des qu|chaque fois qu e?|chaque fois que|a chaque fois que|si|s(?= ils? )|when|whenever|every time|as soon as|once|if)';
const NOTIFY = /\b(?:previen(?:s|t|dre)(?: moi| nous)?|averti\w*(?: moi| nous)?|alerte[rz]?(?: moi| nous)?|notifie[rz]?(?: moi| nous)?|dis (?:le )?moi|envoie(?: moi| nous)? (?:une notification|une alerte|un message)|notify (?:me|us)|alert (?:me|us)|tell (?:me|us)|warn (?:me|us)|let (?:me|us) know|send (?:me|us) (?:a notification|an alert|a message))\b/;

const EVERY = /\b(?:tous les|toutes les|chaque|every|each)\s+(jours?|soirs?|matins?|nuits?|midis?|day|evening|night|morning)\b/;
const TIME = /\b(?:a|at|vers|around|des)\s+(?:(midi|noon)|(minuit|midnight)|(\d{1,2})(?:\s*h(?:eures?)?\s*|\s+)?(\d{2})?(?:\s*h(?:eures?)?)?(?:\s*(am|pm|du matin|du soir|de l apres midi|in the morning|in the evening|at night|o clock))?)(?=\s|$)/;
const SUNSET = say('(?:juste )?(?:au|avant le) coucher (?:du|de) soleil|a la tombee de la nuit|a la nuit tombee|at sunset|at dusk|at nightfall|au crepuscule');
const SUNRISE = say('au lever (?:du|de) (?:soleil|jour)|a l aube|at sunrise|at dawn');
/** Dit après « quand ». */
const SKY: [RegExp, WhenKind][] = [
  [/^(?:le soleil se couche|la nuit tombe|il (?:fait|commence a faire) (?:nuit|noir|sombre)|the sun (?:sets|goes down)|it (?:gets|s|is) dark|night falls)$/, 'sunset'],
  [/^(?:le (?:soleil|jour) se leve|il (?:fait|commence a faire) jour|the sun (?:rises|comes up)|it gets light)$/, 'sunrise'],
];
const GONE = /^(?:tout le monde (?:est (?:parti|sorti|dehors)|part|s en va)|(?:il n y a |y a )?plus personne(?: n est la)?(?: a la maison| dans la maison| chez moi| ici)?|il n y a personne(?: a la maison| dans la maison)?|personne n est (?:la|a la maison)|la maison est vide|(?:je|on|nous) (?:pars|part|partons|m en vais|s en va|sors|sort|sortons|quitte|quittons)(?: (?:de )?(?:la maison|chez moi))?|everyone (?:has left|leaves|is (?:gone|away|out))|(?:nobody|no one) is (?:home|at home|here)|(?:i|we) (?:leave|go out|am out|are out)(?: home| the house)?|the house is empty)$/;
const BACK = /^(?:(?:je|on|nous|quelqu un) (?:rentre|rentrons|arrive|arrivons|reviens|revient|revenons|suis la|est la)(?: (?:a la maison|chez moi|chez nous|de courses|du travail))?|(?:i|we|someone|somebody|anyone) (?:gets?|comes?|arrives?|get|am|is)(?: back)?(?: home)?(?: from work)?)$/;

const ONLY: [Only, RegExp][] = [
  ['weekdays', say('(?:seulement |uniquement |only )?(?:en semaine|les jours de semaine|les jours de travail|du lundi au vendredi|on weekdays|on week days|every weekday|weekdays|monday to friday)')],
  ['weekend', say('(?:seulement |uniquement |only )?(?:(?:le|les|on|at|on the|at the) week ?ends?|(?:le )?samedi et (?:le )?dimanche|every weekend)')],
  ['away', say('(?:seulement |uniquement |only )?(?:(?:s |et qu )il n y a (?:plus )?personne(?: a la maison)?|si personne n est la|si (?:on|je) (?:n est|ne suis|suis) pas la|quand il n y a personne|if (?:nobody|no one) is (?:home|here)|when (?:nobody|no one) is (?:home|here)|if (?:i m|we re) (?:away|out))')],
  ['home', say('(?:seulement |uniquement |only )?(?:s il y a quelqu un(?: a la maison)?|si quelqu un est la|si (?:on|je) (?:est|suis) la|if (?:someone|somebody|anyone) is (?:home|here)|if (?:i m|we re) (?:home|here))')],
  ['night', say('(?:seulement |uniquement |mais seulement |only )?(?:la nuit|de nuit|s il fait (?:nuit|noir|sombre)|(?:et )?qu il fait (?:nuit|noir|sombre)|quand il fait (?:nuit|noir|sombre)|at night|by night|(?:if|when|and) it s dark|after dark)')],
  ['day', say('(?:seulement |uniquement |mais seulement |only )?(?:en journee|le jour|de jour|s il fait jour|quand il fait jour|during the day|in the daytime|if it s light)')],
];

/** « Puis éteins au bout de 5 min », « pendant 5 minutes ». */
const UNDO = /\b(?:(?:et |puis |et puis |and |then |and then )(?:r?eteins?|r?eteindre|referme[rs]?|ferme[rs]?|coupe[rs]?|rallume[rs]?|rouvre[rs]?|turn\w* (?:it |them )?off|turnoff|close|switchoff)(?: la| le| les| l| it| them)? )?(?:(?:au bout de|apres|pendant|for|after) (\d+) ?(minutes?|min|heures?|h|hours?)|(\d+) ?(minutes?|min|heures?|h|hours?) (?:apres|plus tard|after|later))\b/;
const span = (n: string, unit: string) => Number(n) * (/^h/.test(unit) ? 60 : 1);

interface Verb { re: RegExp; kinds: WhenKind[]; hold?: boolean }
/** Ce qui arrive à un appareil. L'ordre compte : « reste ouverte » avant « ouverte ». */
const VERBS: Verb[] = [
  { re: say('(?:reste|restent|est restee?|est laissee?|stays?|is left|has been) (?:ouverte?s?|open)'), kinds: ['left'], hold: true },
  { re: say('(?:reste|restent|est restee?|stays?|is left) (?:allumee?s?|on)'), kinds: ['stays'], hold: true },
  { re: say('(?:se |s )?deverrouill\\w*|is unlocked|unlocks?'), kinds: ['unlocks'] },
  { re: say('(?:se |s )?verrouill\\w*|is locked|locks'), kinds: ['locks'] },
  { re: say('(?:s |est |sont |j |on |quelqu un )?ouv(?:re|rent|erte?s?|rir)|is opened|is open|opens?'), kinds: ['opens'] },
  { re: say('(?:se |est |sont |je |on )?ferm(?:e|ent|ee?s?|er)|is closed|closes?|shuts?'), kinds: ['closes'] },
  { re: say('(?:s |est |sont |j |on )?allum(?:e|ent|ee?s?|er)|turns? on|turnson|turnon|is turned on|is on|(?:se )?met en marche|demarre|starts?(?: playing)?|joue'), kinds: ['on', 'plays'] },
  { re: say('(?:s |est |sont |j |on )?etei(?:nt|gnent|nte?s?|ndre|ns)|turns? off|turnsoff|turnoff|is turned off|is off|s arrete|stops?(?: playing)?'), kinds: ['off', 'stops'] },
  { re: say('(?:j |on )?appui\\w*(?: sur)?|(?:is )?press(?:ed)?'), kinds: ['pressed'] },
  { re: say('rentre|arrive|gets home|comes home|arrives(?: home)?|is home|est la|gets back'), kinds: ['arrives'] },
  { re: say('part|s en va|quitte(?: la maison)?|sort|leaves(?: home)?|goes out'), kinds: ['leaves'] },
];
const QUIET = say('(?:il n y a |il y a |y a )?plus (?:personne|de mouvement|aucun mouvement)(?: ne bouge)?|personne(?: ne bouge)?|(?:there is )?(?:nobody|no one|no more motion|no motion)');
const SEEN = say('(?:il y a |on detecte |detecte |ca detecte )?(?:du |un )?mouvements?(?: est detecte)?|(?:il y a )?quelqu un (?:passe|entre|est|bouge|marche|arrive|va)|quelqu un|(?:on|je) (?:passe|entre|vais|va|suis|est|marche|arrive)|ca bouge|(?:une )?presence(?: est detectee)?|(?:there is |there s )?(?:motion|movement)(?: is detected)?|(?:someone|somebody|i) (?:enters?|walks?(?: into| in)?|goes?(?: into| in)?|is|am|passes?|moves?)');
const DURING = /\b(?:(?:pendant|depuis|plus de|for|for more than|more than) )*(\d+) ?(minutes?|min|heures?|h|hours?)\b/;

const OVER = say('(?:depasse|passe au dessus de|monte au dessus de|est au dessus de|(?:est )?superieure? a|(?:il y a |il fait )?plus de|goes? (?:above|over)|is (?:above|over)|exceeds?|above|over|(?:is )?more than)');
const UNDER = say('(?:(?:descend|passe|tombe|est) (?:en dessous de|au dessous de|sous)|en dessous de|sous|(?:est )?inferieure? a|(?:il y a |il fait )?moins de|drops? (?:below|under)|goes? (?:below|under)|is (?:below|under)|below|under|(?:is )?less than)');
const MEASURES: [string, RegExp, RegExp?][] = [
  ['temperature', say('(?:la |the )?temperatures?|degres|degrees|il fait|it s|it is'), say('degres|degrees|celsius')], ['humidity', say('(?:l |the )?humidite|humidity')],
  ['carbon_dioxide', say('(?:le |the )?(?:taux de )?co2|ppm')], ['power', say('(?:la |the )?(?:consommation|puissance|power)|consomme|uses|watts?|w\\b')], ['illuminance', say('(?:la )?luminosite|lux|brightness')],
];
/** Ce qui doit alerter : « quand il y a une fuite, préviens-moi ». */
const ALARMS: [string, RegExp][] = [
  ['moisture', say('(?:il y a )?(?:une |de l )?(?:fuite(?: d eau)?|eau(?: par terre)?|inondation)|(?:there is )?(?:a )?(?:water )?leak|water')], ['smoke', say('(?:il y a )?(?:de la )?fumee|(?:il y a )?(?:le )?feu|(?:there is )?smoke|fire')],
  ['gas', say('(?:il y a )?(?:du |une fuite de )?gaz|gas')],
];
const LITTLE = say('la|le|les|l|de|du|des|d|dans|sur|un|une|the|a|an|in|of|on|at|to|il|y|ca|c|est|se|s|qu|que|sa|ma|mon|my|deja|alors|then|et|and|puis|automatiquement|automatically|toujours|always|seulement|only|too|aussi');

/** Il ne reste que des petits mots. */
const done = (s: string) => { const b = new Bite(s); b.eatAll(LITTLE); return !b.left.length; };

/** Une porte, une fenêtre, un volet, un détecteur : ce que nomme le déclencheur. */
function targets(p: Bite, home: TalkHome, fits: (t: TalkThing) => boolean, motion = false): TalkThing[] | null {
  const keep = p.s, both = keep.split(/ (?:ou|et|or|and) /);
  // « Léo ou Emma » : chacun doit être trouvé.
  if (both.length > 1) { const all = both.map((x) => targets(new Bite(x.trim()), home, fits, motion)); return all.every((x) => x) ? [...new Set(all.flatMap((x) => x!))] : null; }
  const named = namedIn(p, home, fits).things;
  if (named.length === 1) {
    const q = new Bite(keep), own = [named[0].name, ...(named[0].also ?? [])].flatMap(words);
    q.s = q.s.split(' ').map((w) => (own.some((x) => x === w || (w.length > 4 && x.startsWith(w.slice(0, -1)))) ? '' : w)).join(' ');
    KIND_WORDS.forEach((re) => q.eatAll(re));
    placesIn(q, home);
    if (done(q.s)) return named;
  }
  const kind = WHAT.find(([, re]) => p.eat(re) !== null)?.[0] ?? null, many = /\b(?:une|un|des|les|a|any|an)\b/.test(keep);
  const { place, which } = placesIn(p, home);
  if (which || !done(p.s)) return null;
  const pool = home.things.filter((t) => fits(t) && (!kind || isKind(t, kind)) && ((!place.rooms.length && !place.floors.length) || inside(t, place)));
  if (!pool.length || (!kind && !place.rooms.length && !place.floors.length)) return null;
  if (pool.length === 1 || motion || (place.rooms.length && kind !== 'door')) return pool;
  // « La porte », dans une maison qui en a plusieurs : celle de l'entrée.
  const front = pool.filter((t) => roomTypeOf(home.rooms.find((r) => r.key === t.room)?.name) === 'entrance' || /\b(?:entree|front|entrance)\b/.test(plain(t.name)));
  if (kind === 'door' && front.length === 1 && !many) return front;
  return many ? pool : null;
}
const WHAT: [Kind, RegExp][] = [
  ['garage', say('(?:la |the )?(?:porte (?:de |du )?garage|garage door|portail|gate|garage)')], ['window', say('fenetres?|windows?|baies?(?: vitrees?)?|velux')], ['door', say('portes?|doors?')], ['cover', say('volets?|stores?|rideaux?|shutters?|blinds?|curtains?')],
  ['light', say('lumieres?|lampes?|lights?|lamps?')], ['tv', say('teles?|tv|televis\\w+')], ['music', say('musiques?|enceintes?|music|speakers?')], ['lock', say('serrures?|locks?')], ['plug', say('prises?|plugs?')],
];
const KIND_WORDS = [...WHAT.map(([, re]) => re), say('boutons?|interrupteurs?|buttons?|switch(?:es)?|capteurs?|detecteurs?|sensors?|detectors?')];

/** Le déclencheur, seul : « la porte d'entrée s'ouvre ». */
function trigger(text: string, home: TalkHome, states: States): When | null {
  const s = text.trim();
  if (!s) return null;
  const sky = SKY.find(([re]) => re.test(s))?.[1];
  if (sky) return { kind: sky, entities: [] };
  if (GONE.test(s)) return { kind: 'empty', entities: [] };
  // « Quand Léo rentre » : Léo, pas n'importe qui.
  const can = (k: WhenKind) => (t: TalkThing) => whensFor(t.entity, states[t.entity]).includes(k);
  if (BACK.test(s)) return { kind: 'back', entities: [] };
  for (const [cls, re] of ALARMS) {
    const p = new Bite(s);
    if (p.eat(re) === null) continue;
    const { place } = placesIn(p, home), list = home.things.filter((t) => t.cls === cls && domain(t.entity) === 'binary_sensor' && ((!place.rooms.length && !place.floors.length) || inside(t, place)));
    if (done(p.s) && list.length) return { kind: 'alert', entities: list.map((t) => t.entity) };
  }
  const level = numeric(s, home, states);
  if (level) return level;
  const hold = DURING.exec(s), minutes = hold ? span(hold[1], hold[2]) : undefined, bare = hold ? s.replace(hold[0], ' ') : s;
  for (const [kind, re] of [['quiet', QUIET], ['seen', SEEN]] as [WhenKind, RegExp][]) {
    const p = new Bite(bare);
    if (p.eat(re) === null || (kind === 'seen' && hold)) continue;
    const found = targets(p, home, (t) => can(kind)(t) && t.cls !== 'sound' && t.cls !== 'vibration', true);
    if (found) return { kind, entities: found.map((t) => t.entity), ...(kind === 'quiet' && minutes ? { at: minutes } : {}) };
  }
  for (const v of VERBS) {
    for (const kind of v.kinds) {
      const p = new Bite(v.hold ? bare : s);
      if (p.eat(v.re) === null || (hold && !v.hold)) continue;
      const found = targets(p, home, can(kind));
      if (found && (kind !== 'arrives' && kind !== 'leaves' ? true : found.every((t) => domain(t.entity) === 'person'))) return { kind, entities: found.slice(0, 12).map((t) => t.entity), ...(v.hold && minutes ? { at: minutes } : {}) };
    }
  }
  return null;
}

/** « Il fait moins de 18 degrés dans la chambre », « le CO2 du salon dépasse 1000 ». */
function numeric(s: string, home: TalkHome, states: States): When | null {
  // Le nombre tout seul : pas le 2 de « CO2 ».
  const n = /(?:^|\s)(\d+(?:\.\d+)?)(?=\s|$)/.exec(s);
  if (!n) return null;
  const p = new Bite(s.replace(n[0], ' ')), below = p.eat(UNDER) !== null, above = !below && p.eat(OVER) !== null;
  if (!below && !above) return null;
  const measure = MEASURES.find(([, re, alt]) => p.has(re) || (alt && p.has(alt)));
  if (!measure) return null;
  MEASURES.forEach(([, re, alt]) => { p.eatAll(re); if (alt) p.eatAll(alt); });
  p.eatAll(say('pourcent|percent|celsius|fait|dehors|outside'));
  const out = /\b(?:dehors|outside)\b/.test(s), { place, which } = placesIn(p, home);
  if (which || !done(p.s)) return null;
  const pool = home.things.filter((t) => domain(t.entity) === 'sensor' && t.cls === measure[0] && whensFor(t.entity, states[t.entity]).length && (place.rooms.length || place.floors.length ? inside(t, place) : out ? /\b(?:ext|exterieur\w*|dehors|outside|outdoor|jardin|garden|terrasse)\b/.test(plain(t.name)) : true));
  return pool.length === 1 || (pool.length && place.rooms.length) ? { kind: below ? 'below' : 'above', entities: [pool[0].entity], at: Number(n[1]) } : null;
}

/** L'action : un ordre comme un autre, ou « préviens-moi ». */
function action(text: string, home: TalkHome, near: string | null): Recipe['then'] | null {
  const s = text.trim();
  if (!s) return null;
  const u = understand(s, { ...home, here: near ?? home.here });
  if (!u || u.orders.length !== (u.which ? 0 : 1)) return null;
  if (u.which) {
    // « Coupe le chauffage » : partout. « Allume la lumière », sans dire où : en rentrant, c'est l'entrée.
    const { which } = u, { order } = which;
    if (which.by !== 'room' || order.type !== 'do') return null;
    const hall = which.options.find((o) => roomTypeOf(o.label) === 'entrance'), pick = order.kind === 'climate' ? which.options : hall ? [hall] : [];
    return pick.length ? thenOf({ ...order, entities: pick.flatMap((o) => (chosen(which, o.id, home) as DoOrder).entities) }) : null;
  }
  const o = u.orders[0];
  if (o.type === 'run') { const d = domain(o.entity); return d === 'scene' ? { kind: 'scene', entities: [o.entity] } : d === 'script' ? { kind: 'run', entities: [o.entity] } : { kind: 'on', entities: [o.entity] }; }
  return o.type === 'do' ? thenOf(o) : null;
}

function thenOf(o: DoOrder): Recipe['then'] | null {
  if (!o.entities.length || o.color) return null;
  const heat = o.entities.every((id) => domain(id) === 'climate'), light = o.entities.every((id) => domain(id) === 'light');
  let kind: ThenKind | null = o.act === 'set' ? (heat ? 'heat' : light ? 'on' : null) : o.act === 'off' && heat ? 'cut' : (({ on: 'on', off: 'off', open: 'open', close: 'close', lock: 'lock', play: 'play', pause: 'pause', start: 'start', dock: 'dock' } as Partial<Record<string, ThenKind>>)[o.act] ?? null);
  if (kind === 'on' && heat) kind = null;
  if (!kind || !o.entities.every((id) => thensFor(id).includes(kind!))) return null;
  return { kind, entities: o.entities, ...(o.act === 'set' && o.value !== undefined ? { level: o.value } : {}) };
}

/** « à 22 h 30 », « at 7 pm », « à midi » → « 22:30 ». */
function clockOf(m: RegExpExecArray, evening: boolean): string | null {
  if (m[1]) return '12:00';
  if (m[2]) return '00:00';
  let h = Number(m[3]);
  const min = Number(m[4] ?? 0), part = m[5] ?? '';
  if (h > 24 || min > 59) return null;
  if ((/pm|soir|evening|night|apres midi/.test(part) || (evening && !part)) && h < 12 && h > 0) h += 12;
  if (part === 'am' && h === 12) h = 0;
  return `${String(h % 24).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Une phrase qui parle de plus tard : l'automatisation qu'elle décrit, sinon `null`. */
export function whenever(text: string, home: TalkHome, states: States): Recipe | null {
  let s = ` ${politely(plain(text), NOTIFY)} `.replace(/\b(?:fais en sorte qu?e?|make sure(?: that)?|il faudrait qu?e?|doit|doivent|devrait|devraient|should|must)\b/g, ' ').replace(/ +/g, ' ');
  if (!new RegExp(`\\b${LINK}\\b`).test(s) && !EVERY.test(s) && !SUNSET.test(s) && !SUNRISE.test(s) && !(TIME.test(s) && ONLY.slice(0, 2).some(([, re]) => re.test(s)))) return null;
  const take = (re: RegExp): RegExpExecArray | null => { const m = re.exec(s); if (m) s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`.replace(/ +/g, ' '); return m; };
  const phone = take(NOTIFY) !== null;

  // Une heure, ou le soleil : ces mots-là se retirent de la phrase, où qu'ils soient.
  let when: When | null = null, only: Only | null = null;
  const every = EVERY.exec(s), days = ONLY.slice(0, 2).some(([, re]) => re.test(s));
  if (SUNSET.test(s)) { take(SUNSET); when = { kind: 'sunset', entities: [] }; } else if (SUNRISE.test(s)) { take(SUNRISE); when = { kind: 'sunrise', entities: [] }; }
  if (!when && (every || days)) {
    const evening = /soir|evening|nuit|night/.test(every?.[1] ?? ''), at = TIME.exec(s), clock = at ? clockOf(at, evening) : null;
    if (at && !clock) return null;
    if (clock) { take(TIME); when = { kind: 'time', entities: [], at: clock }; } else if (every && evening) when = { kind: 'sunset', entities: [] }; else if (every && /matin|morning/.test(every[1])) when = { kind: 'time', entities: [], at: '07:30' };
  }
  if (every && when) take(EVERY);
  // « Seulement la nuit », « en semaine » ; sans autre déclencheur, « quand il fait nuit » en est un.
  const whole = s;
  for (const [k, re] of ONLY) if (!only && re.test(s)) { const back = s; take(re); if (!when && !new RegExp(`\\b${LINK}\\b`).test(s)) { s = back; continue; } only = k; }
  const undoing = (part: string): [string, number | null] => { const m = UNDO.exec(part); return m ? [part.replace(m[0], ' '), span(m[1] ?? m[3], m[2] ?? m[4])] : [part, null]; };
  const build = (w: When, doing: string): Recipe | null => {
    const [rest, undo] = undoing(doing), room = home.things.find((t) => t.entity === w.entities[0])?.room ?? null;
    const then = phone ? (done(rest) ? { kind: 'notify' as ThenKind, entities: [] } : null) : action(rest, home, room);
    if (!then || then.entities.some((id) => w.entities.includes(id))) return null;
    // Exactement ce qui a été dit. Une lampe allumée par un passage s'éteint quand même : sinon, elle resterait allumée.
    const base = sensible({ when: w, then, only: 'always', undo: null }, states), out: Recipe = { ...base, when: { ...base.when, kind: w.kind, ...(w.at === undefined ? {} : { at: w.at }) }, then: { ...base.then, ...(then.level === undefined ? {} : { level: then.level }) }, only: only ?? 'always', undo: undo ?? (w.kind === 'seen' ? base.undo : null) };
    if (out.when.kind === 'opens' && out.when.at !== undefined) delete out.when.at;
    return undo !== null && !canUndo(out) ? null : out;
  };
  if (when) return build(when, s.trim());

  // « Quand X, fais Y » : on ne sait pas où finit X, on essaie chaque mot. « Fais Y quand X » : c'est le mot qui les sépare.
  const tryAll = (phrase: string): Recipe | null => {
    const m = new RegExp(`(?:^|\\s)${LINK}\\s`).exec(phrase);
    if (!m) return null;
    const before = phrase.slice(0, m.index).trim(), after = phrase.slice(m.index + m[0].length).trim();
    if (!done(before) || (phone && done(after) === false && done(before))) {
      const [rest, undo] = undoing(after), w = trigger(rest, home, states) ?? trigger(after, home, states);
      const r = w ? build(w, before) : null;
      if (r) return undo !== null && canUndo(r) && r.when.kind !== 'left' && r.when.kind !== 'quiet' && r.when.kind !== 'stays' ? { ...r, undo } : r;
      if (!done(before)) return null;
    }
    const list = after.split(' ').filter(Boolean);
    for (let i = list.length - 1; i > 0; i--) {
      const w = trigger(list.slice(0, i).join(' '), home, states), r = w ? build(w, list.slice(i).join(' ')) : null;
      if (r) return r;
    }
    return null;
  };
  const found = tryAll(s.trim());
  if (found || !only) return found;
  // Les mots pris pour une condition étaient peut-être le déclencheur lui-même.
  only = null;
  return tryAll(whole.trim());
}
