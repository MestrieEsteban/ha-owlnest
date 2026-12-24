/**
 * plan/describe.ts — comprendre « un appartement de 70 m² avec deux chambres ».
 *
 * Sans IA ni réseau : on cherche ce qui compte pour dessiner (des pièces, leur
 * nombre, des surfaces, des niveaux), en français et en anglais, et on retient
 * ce qu'on n'a pas compris pour le dire. `arrange.ts` range ensuite ces pièces.
 *
 * Deux temps : `scan` découpe le texte en mots qui ont un sens (« deux »,
 * « chambres », « à l'étage »), puis `readWords` les relie entre eux. La même
 * lecture sert à corriger : « ajoute un bureau », « 90 m² », « sans garage »
 * s'appliquent à ce qui avait été demandé avant.
 *
 * Pas de « regarder en arrière » dans les expressions régulières : les iPad
 * d'avant 2023 refusent alors tout le fichier, donc toute la carte.
 */

import type { RoomType } from './rooms';

export interface WishRoom {
  type: RoomType;
  /** Le nom donné par la personne (« Chambre de Léa »), s'il dit plus que la sorte de pièce. */
  name?: string;
  /** Surface demandée, en m². */
  area?: number;
  /** « Grand », « petit » : plus ou moins que d'habitude. */
  scale?: number;
  /** 0 : en bas ; 1 : à l'étage ; -1 : au sous-sol. */
  level?: number;
}

export interface HomeWish {
  /** Surface habitable demandée, en m². */
  area?: number;
  /** Largeur et profondeur de la maison, en mètres. */
  size?: { w: number; d: number };
  /** Niveaux au-dessus du sol. */
  levels?: number;
  /** Un appartement : ni cave ni garage accolés. */
  flat?: boolean;
  /** Cuisine ouverte sur le salon, ou fermée. */
  open?: boolean;
  /** Nombre de chambres et de bureaux déduit de « T3 » ou « 4 pièces ». */
  bedrooms?: number;
  rooms: WishRoom[];
  /** Ce que la personne ne veut pas. */
  without?: RoomType[];
}

export interface Understood {
  wish: HomeWish;
  /** Y avait-il quelque chose à dessiner là-dedans ? */
  found: boolean;
  /** Ce qui n'a pas été compris, tel qu'écrit. */
  missed: string[];
  /** La phrase place les pièces les unes par rapport aux autres : seul un dessin ou une IA sait le faire. */
  placed: boolean;
}

/** Surface courante de chaque pièce, en m². */
export const USUAL_AREA: Record<RoomType, number> = {
  living: 25, kitchen: 10, dining: 12, bedroom: 11.5, bathroom: 5.5, toilet: 2, entrance: 5, corridor: 5,
  office: 9, laundry: 4.5, garage: 18, terrace: 16, storage: 4,
};
/** Au-delà, une surface dite seule parle du logement, plus de la pièce. */
const MOST: Partial<Record<RoomType, number>> = { living: 60, kitchen: 28, dining: 30, bedroom: 28, bathroom: 15, toilet: 5, office: 25, garage: 45, terrace: 40, laundry: 14, storage: 25 };
const fits = (type: RoomType, m2: number, k = 1) => m2 <= (MOST[type] ?? 30) * k;
/** On n'en a qu'un : en reparler, c'est parler du même. */
const ONLY_ONE: RoomType[] = ['living', 'kitchen', 'dining', 'entrance'];

// ── Le vocabulaire ──────────────────────────────────────────────────────────

/** Les pièces, telles qu'on les écrit. */
const NOUNS: [RoomType, string][] = [
  ['bedroom', "(?:kids?|children|guest|master|teen(?:ager)?|baby)'?(?:s'?)? rooms?"],
  ['bathroom', "salles? de b[a-z]{2,4}|salles? d'eaux?|sdb|sde|ba|bath ?rooms?|baths?|shower ?rooms?|wet ?rooms?|en-?suites?"],
  ['toilet', 'w\\.?c\\.?s?|toilettes?|toilets?|powder rooms?|cloak ?rooms?|half[- ]baths?(?: ?rooms?)?'],
  ['dining', 'salles? a manger|dining(?:[- ]?rooms?)?|coin repas'],
  ['living', 'salons?|sejours?|pieces? (?:de|a) vi(?:e|vre)|living(?:[- ]?rooms?)?|lounges?|sitting[- ]?rooms?|family[- ]?rooms?|great[- ]?rooms?'],
  ['kitchen', '(?:coin[- ])?cuisines?|kitchens?|kitchenettes?'],
  ['bedroom', 'chambres?(?: a coucher)?|chs?|br|suites?|bed ?rooms?|beds?|nurser(?:y|ies)'],
  ['office', "bureaux?|(?:home[- ]?)?offices?|stud(?:y|ies)|salles? de (?:jeux?|sport|musique|cinema|lecture)|play ?rooms?|games? ?rooms?|(?:home[- ]?)?gyms?|home[- ]?(?:cinemas?|theat(?:er|re)s?)|media ?rooms?|ateliers?|workshops?|bibliotheques?|librar(?:y|ies)"],
  ['corridor', 'couloirs?|corridors?|hall ?ways?|degagements?|paliers?|landings?'],
  ['entrance', "halls? d'entree|entrees?|halls?|vestibules?|entrance(?: ?halls?)?|entry(?: ?ways?)?|foyers?|mud ?rooms?"],
  ['garage', 'garages?|car ?ports?'],
  ['laundry', 'buanderies?|laundr(?:y|ies)(?: ?rooms?)?|utility(?: ?rooms?)?|celliers?|arriere[- ]cuisines?|lingeries?'],
  ['terrace', 'terrasses?|balcons?|balcon(?:y|ies)|terraces?|decks?|patios?|loggias?|verandas?'],
  ['storage', 'caves?|cellars?|rangements?|placards?|dressings?(?: ?rooms?)?|(?:walk[- ]in )?closets?|walk[- ]in wardrobes?|pantr(?:y|ies)|storage(?: ?rooms?)?|store ?rooms?|debarras|local technique|chaufferies?|boiler rooms?'],
];
/** Le mot de tous les jours, ou son abréviation : notre propre nom de pièce le dit aussi bien. */
const PLAIN = /^(?:chs?|br|ba|sdb|sde|w\.?c\.?s?|beds?|baths?|half[- ]baths?|salle de b[a-z]{2,4}|toilettes?|toilets?|coin.*|chambre(?: a coucher)?|salon|cuisine|garage|terrasse|terrace|bureau|entree|buanderie|couloir|rangement|salle a manger|living(?:[- ]?room)?|dining(?:[- ]?room)?|kitchen|bed ?room|bath ?room|office|entrance|corridor|utility|laundry(?: ?room)?|storage|en-?suites?)$/;

const NUMBERS: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8,
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8,
};
const N = '(\\d{1,2}|un|une|deux|trois|quatre|cinq|six|sept|huit|one|two|three|four|five|seven|eight)';
const D = '(\\d{1,2}(?:[.,]\\d{1,2}|m\\d{2})?)';
const num = (s: string) => NUMBERS[s] ?? parseInt(s, 10);
const dec = (s: string) => parseFloat(s.replace(/[,m]/, '.'));

/** Des mots qui ne changent rien au dessin. */
const FILLER = new Set((
  'je j ai aimerais aimerai voudrais veux souhaite souhaiterais cherche dessine dessinez dessiner construis construire cree creer fais fait faire moi nous on il elle ils elles y est sont ont avons c ce cet cette ces ca qui que qu ou d de du des en dans sur sous pour par aux au a son sa ses leur '
  + 'mon ma mes ton ta tes notre nos votre vos immobilier type piece pieces environ presque peu pres total totale surface superficie habitable habitables carre carres mettre mets chacun chacune chaque si possible comme voila donc tres assez bien aussi juste simplement comprenant comprend compose composee '
  + 'beau belle belles joli jolie jolis moderne modernes ancien ancienne neuf neuve simple classique contemporain contemporaine lumineux lumineuse spacieux spacieuse familial familiale equipee equipe amenagee amenage aere aeree confortable confortables attenant attenante independant independants commun commune petit-dejeuner '
  + 'personnes personne famille enfants enfant couple parents porte portes fenetre fenetres mur murs niveau niveaux etage etages bas haut place vraiment svp merci stp bonjour salut hello hi please thanks thank '
  + 'i id im ive we want would like need have has had got my our your their there is are be to of for in on at it its that this which about around roughly approximately total some build make draw design create give me us floor floors area space square level levels storey story each '
  + 'should could must can will may '
  + 'nice modern bright cosy cozy spacious comfortable simple shared family people person kids children detached room rooms door doors window windows very really just so then ensuite puis '
  + 'jardin garden parking sized style salle droite gauche cote nord sud est ouest fond centre milieu face arriere avant pres loin left right north south east west behind front next between'
).split(' '));

/** Dire où une pièce se trouve par rapport à une autre : au-delà de cette lecture. */
const PLACED = /\ba (?:droite|gauche|cote)\b|\bau (?:nord|sud|fond|centre|milieu)\b|\ba l'(?:est|ouest|arriere|avant)\b|\ben (?:l|u|t)\b|\ben face\b|\bdonnant sur\b|\battenante?s?\b|\bcommunicante?s?\b|\bentre (?:le|la|les)\b|\bnext to\b|\bon the (?:left|right)\b|\b(?:north|south|east|west)\b|\bbehind\b|\bin front of\b|\bl[- ]shaped\b|\bbetween\b|\badjacent\b/;

type Token = { s: number; e: number } & (
  | { k: 'stop' | 'sep' | 'and' | 'nor' | 'the' | 'dont' | 'no' | 'add' | 'more' | 'less' | 'big' | 'small' | 'double' | 'open' | 'shut' | 'word' | 'who' | 'skip' }
  | { k: 'num'; n: number; said: boolean }
  | { k: 'area'; m2: number; more?: number[] }
  | { k: 'size'; w: number; d: number }
  | { k: 'level'; level: number; here: boolean }
  | { k: 'under' }
  | { k: 'levels'; n: number }
  | { k: 'home'; bedrooms?: number; flat?: boolean }
  | { k: 'room'; type: RoomType; many: boolean; half?: boolean }
);

type Rule = [RegExp, (m: RegExpExecArray) => Record<string, unknown> & { k: string }];
/** Un motif lu à un endroit précis, et qui s'arrête en fin de mot. */
const at = (src: string) => new RegExp(`(?:${src})(?![a-z0-9])`, 'y');
const word = (k: string, src: string): Rule => [at(src), () => ({ k })];

const RULES: Rule[] = [
  // Ce qui est chiffré.
  [new RegExp(`${D} ?(?:m|metres?|meters?|ft|feet|')? ?(?:x|\\*|par|sur|by) ?${D}(?: ?(ft|feet|')| ?(?:m|metres?|meters?)(?![a-z0-9])| ?(?![a-z0-9²]))`, 'y'), (m) => ({ k: 'size', w: dec(m[1]) * (m[3] ? 0.3048 : 1), d: dec(m[2]) * (m[3] ? 0.3048 : 1) })],
  [at(`${D}(?: ?m2)? ?(?:et|and|&|/) ?${D} ?(?:m2|sqm|sq\\.? ?m)`), (m) => ({ k: 'area', m2: dec(m[1]), more: [dec(m[2])] })],
  [at('(\\d{1,2} \\d{3}|\\d{1,4}(?:[.,]\\d{1,3})?) ?(m2|m carres?|metres? carres?|sqm|sq\\.? ?m|square met(?:er|re)s?|sq\\.? ?ft|sqft|square f(?:oo|ee)t|pieds? carres?)'), (m) => {
    const feet = /f(?:t|oo|ee)|pied/.test(m[2]);
    // « 1,200 sq ft » : des milliers, pas des décimales.
    const v = /^\d{1,2}[ .,]\d{3}$/.test(m[1]) ? parseInt(m[1].replace(/\D/g, ''), 10) : dec(m[1]);
    return { k: 'area', m2: Math.round(v * (feet ? 0.092903 : 1) * 10) / 10 };
  }],
  // Les niveaux.
  [at("(?:au|en|dans le) sous[- ]sol|in the basement|sous[- ]sol ?(?=:)|basement ?(?=:)"), () => ({ k: 'level', level: -1, here: false })],
  [at('sur sous[- ]sol|sous[- ]sols?|basements?'), () => ({ k: 'under' })],
  [at("(?:au |le )?(?:deuxieme|second|2e|2eme|2nd) etage|(?:on the )?(?:second|2nd) floor"), () => ({ k: 'level', level: 2, here: false })],
  [at("a l'etage|(?:au |le )?(?:premier|1er) etage|au premier|en haut|dans les combles|sous les (?:toits|combles)|in the attic|(?:on the )?(?:first|1st|upper|top) floor|etage ?(?=:)"), () => ({ k: 'level', level: 1, here: false })],
  [at('upstairs ?(?=:)'), () => ({ k: 'level', level: 1, here: false })],
  [at('upstairs'), () => ({ k: 'level', level: 1, here: true })],
  [at("(?:au |le )?(?:rez[- ]de[- ]chaussee|rdc|rez)|en bas|(?:on the )?ground floor"), () => ({ k: 'level', level: 0, here: false })],
  [at('downstairs ?(?=:)'), () => ({ k: 'level', level: 0, here: false })],
  [at('downstairs'), () => ({ k: 'level', level: 0, here: true })],
  [at('de plain[- ]pied|plain[- ]pied|(?:single|one|1)[- ](?:store?ys?|stor(?:ey|y|ies)|level|floor)|bungalow'), () => ({ k: 'levels', n: 1 })],
  [at('r ?\\+ ?([1-3])'), (m) => ({ k: 'levels', n: num(m[1]) + 1 })],
  [at('triplex|(?:three|3)[- ](?:store?y|stor(?:ey|eys|ies)|floors?|levels?)|(?:sur )?(?:trois|3) niveaux|(?:a |avec )?(?:deux|2) etages'), () => ({ k: 'levels', n: 3 })],
  [at('duplex|(?:two|2)[- ](?:store?y|stor(?:ey|eys|ies)|floors?|levels?)|(?:sur )?(?:deux|2) niveaux|a etages?|avec (?:un )?etage|(?:un|1) etage|with an? upstairs'), () => ({ k: 'levels', n: 2 })],
  // Le logement en bloc.
  [at('studios?|studette'), () => ({ k: 'home', bedrooms: 0, flat: true })],
  [at('[tf] ?([1-9])(?: ?bis)?'), (m) => ({ k: 'home', bedrooms: num(m[1]) - 1, flat: true })],
  [at(`${N} pieces?(?: principales?)?(?! (?:de|d'|a)(?! ?\\d\\d))`), (m) => ({ k: 'home', bedrooms: Math.max(0, num(m[1]) - 1) })],
  [at('appartements?|apparts?|flats?|apartments?|condos?|lofts?|penthouse'), () => ({ k: 'home', flat: true })],
  [at('maisons?|maisonnette|pavillons?|villas?|chalets?|fermes?|logements?|logis|biens?|houses?|homes?|cottages?|cabins?|chez (?:moi|nous)|place|dwelling|mobil[- ]?home|tiny ?house'), () => ({ k: 'home' })],
  // Les meubles ne sont pas des chambres.
  word('skip', '(?:double|single|king|queen|bunk|sofa)[- ]?(?:size[d]? )?beds?|lits?(?: doubles?| simples?)?|place de parking|au total|en tout|in total'),
  // Les pièces.
  [at(`(\\d)(?:\\.5| 1\\/2) baths?(?: ?rooms?)?`), (m) => ({ k: 'room', type: 'bathroom', many: true, half: true, n: num(m[1]) })],
  ...NOUNS.map(([type, src]): Rule => [at(src), (m) => ({ k: 'room', type, many: /(?:s|eaux)$/.test(/^salles? /.test(m[0]) ? m[0].split(' ')[0] : m[0]) && !/^(?:sas|wcs|debarras|toilettes)$/.test(m[0]) })]),
  // Les petits mots qui relient.
  word('no', "sans|pas d['e]|aucune?|enleve[rz]?|supprime[rz]?|retire[rz]?|without|no|not|remove|delete|drop"),
  word('add', "ajoute[rz]?|rajoute[rz]?|en plus|de plus|encore|supplementaires?|(?:deux|trois|quatr|cinqu)ieme|seconde?|add|another|extra|additional|third|fourth|one more|more"),
  word('more', "agrandi[rstz]*|elargi[rstz]*|plus (?:grande?s?|spacieu(?:x|se))|trop petite?s?|bigger|larger|enlarge|too small"),
  word('less', "redui[rstz]*|retreci[rstz]*|plus petite?s?|trop grande?s?|smaller|shrink|too (?:big|large)"),
  word('big', 'grande?s?|vastes?|immenses?|big|large|huge'),
  word('small', 'petite?s?|small|little|tiny'),
  word('double', 'doubles?|two[- ]car|2[- ]car|deux voitures|2 voitures'),
  word('open', "(?:semi[- ])?ouverte?s?(?: sur)?|americaine|open(?:[- ]plan)?(?: (?:to|onto))?"),
  word('shut', 'fermee?s?|closed|separee?s?|independante?s?|separate'),
  word('dont', 'dont|including|of which|one of (?:which|them)|parmi lesquelles'),
  word('nor', 'ni|nor|or'),
  word('and', 'et|and'),
  word('sep', 'avec|with|plus|puis|ainsi que|as well as|then'),
  word('the', "les?|la|l(?=')|the|mon|ma|mes|my"),
  // De qui, de quoi : « parentale », « d'amis », « master ».
  word('who', "parentale?s?|parents?|principale?s?|amis?|invites?|enfants?|bebe|ados?|jumeaux|jumelles|filles?|garcons?|fils|master|main|guests?|kids?'?|child(?:ren)?(?:'?s)?|teen(?:ager)?s?|baby"),
  [at(N), (m) => ({ k: 'num', n: num(m[1]), said: !/^une?$/.test(m[1]) })],
  [at('an?'), () => ({ k: 'num', n: 1, said: false })],
];

/** Les mots qu'on écrit souvent de travers, surtout sur un téléphone. */
const KNOWN = ('chambre chambres cuisine salon sejour salle salles manger toilettes bureau garage terrasse balcon entree buanderie couloir dressing cellier appartement maison etage chaussee ouverte fermee parentale studio ajoute enleve supprime agrandis '
  + 'bedroom bedrooms bathroom bathrooms kitchen living dining toilet laundry terrace balcony office entrance apartment house floors upstairs downstairs storage remove another bigger smaller').split(' ');

/** À une lettre près : oubliée, en trop, changée, ou deux échangées. */
function almost(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return a === b;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (x: number, y: number) => a.slice(x) === b.slice(y);
  return rest(i + 1, i + 1) || rest(i + 1, i) || rest(i, i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(i + 2, i + 2));
}

/** Corrige « chambe », « cusine », « sallon » : on les comprend sans hésiter. */
const spell = (s: string) => s.replace(/[A-Za-zÀ-ÿ]{5,}/g, (w) => {
  const p = plain(w);
  if (KNOWN.includes(p) || FILLER.has(p) || RULES.some(([re]) => { re.lastIndex = 0; const m = re.exec(p); return !!m && m[0].length === p.length; })) return w;
  return KNOWN.find((k) => almost(p, k)) ?? w;
});

/** Sans accents ni majuscules, signe pour signe : les positions restent celles du texte. */
const plain = (s: string) => Array.from(s).map((c) => {
  if (c === '²') return '2';
  if (c === '’' || c === '‘' || c === '`') return "'";
  if (c === '×') return 'x';
  if (c === '\u00a0' || c === '\u202f' || c === '\t') return ' ';
  const n = c.normalize('NFD')[0].toLowerCase();
  return n.length === c.length ? n : c;
}).join('');

const FRENCH = /\b(?:une?|et|avec|sans|le|la|les|salon|sejour|cuisine|chambres?|maison|appartement|bureau|salle)\b/;

function scan(raw: string, s: string, french: boolean): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === ':' || c === '"' || c === "'" || c === '«' || c === '»') { i++; continue; }
    if (/[.!?;\n]/.test(c)) { out.push({ k: c === ';' || c === '\n' ? 'sep' : 'stop', s: i, e: i + 1 }); i++; continue; }
    if (!/[a-z0-9]/.test(c)) { if (c !== '-' || s[i - 1] === ' ' || s[i - 1] === undefined) out.push({ k: 'sep', s: i, e: i + 1 }); i++; continue; }
    let hit: Token | null = null;
    for (const [re, make] of RULES) {
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m || !m[0]) continue;
      // « Ensuite » : une salle de bain en anglais, « après » en français.
      if (french && /^ensuite$/.test(m[0])) continue;
      const { n, ...rest } = make(m) as { n?: number; k: string };
      if (rest.k === 'room' && n !== undefined) out.push({ k: 'num', n, said: true, s: i, e: i });
      hit = { ...rest, ...(rest.k !== 'room' && n !== undefined ? { n } : {}), s: i, e: i + m[0].trimEnd().length } as Token;
      break;
    }
    if (!hit) {
      const m = /^[a-z0-9]+(?:'s(?![a-z])|-[a-z0-9]+)?/.exec(s.slice(i))!;
      const said = m[0].replace(/'s$/, '');
      hit = { k: said.length < 2 || FILLER.has(said) || /^\d+$/.test(said) ? 'skip' : 'word', s: i, e: i + m[0].length };
    }
    if (hit.k !== 'skip') out.push(hit);
    i = Math.max(hit.e, i + 1);
  }
  return out;
}

// ── La grammaire ────────────────────────────────────────────────────────────

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const near = (v: number) => Math.round(v * 10) / 10;
/** Les pièces qu'un « à l'étage » dit plus loin emmène avec lui : « deux chambres et une salle de bain à l'étage ». */
const UPSTAIRS: RoomType[] = ['bedroom', 'bathroom', 'toilet', 'office', 'storage', 'laundry'];

/** Entre une pièce et ce qui la nomme : « chambre de Léa », « chambre d'amis », « office for Paul ». */
const LINK = /^[ '-]*(?:(?:de|d|du|des|of|for|pour|a|aux?|la|le|les|l|the)[ ']+)*$/;

/** Lit une phrase ; `before` est ce qui avait déjà été compris, qu'elle corrige ; `now`, la surface actuelle. */
export function readWords(text: string, before?: HomeWish, now?: number): Understood {
  const raw = spell(text.normalize('NFC').replace(/[•*·–—]/g, '-').replace(/\r/g, ''))
    // « 3ch 2sdb » : comme dans les petites annonces.
    .replace(/(\d)(?=(?:chs?|chambres?|sdb|sde|wc|pi[eè]ces?|beds?|baths?|br|ba)(?![a-z]))/gi, '$1 ');
  const flat = plain(raw), french = FRENCH.test(flat), toks = scan(raw, flat, french);
  const wish: HomeWish = before
    ? { ...before, rooms: before.rooms.map((r) => ({ ...r })), without: [...(before.without ?? [])] }
    : { rooms: [], without: [] };
  const missed: string[] = [];
  let found = false;

  interface Pending { count?: number; said?: boolean; area?: number; scale?: number; grow?: number; no?: boolean; the?: boolean; dont?: boolean; from?: number; who?: boolean }
  let pend: Pending = {}, adding = false;
  /** Les dernières pièces dites : ce qui suit parle d'elles. */
  let last: { rooms: WishRoom[]; type: RoomType; clause: number; from: number; end: number; counted: boolean } | null = null;
  /** Les pièces reliées par « et » depuis la dernière virgule. */
  let chain: WishRoom[] = [];
  let clause = 0, homeClause = -1, prefix: number | undefined, since = 0, below = false;
  /** Combien de surfaces ont déjà été données aux dernières pièces. */
  let shared = 0;
  /** Les mots déjà pris dans le nom d'une pièce. */
  const taken = new Set<Token>();
  const here = () => (last && last.clause === clause ? last : null);

  const setArea = (rooms: WishRoom[], m2: number) => { for (const r of rooms) { r.area = near(m2); delete r.scale; } };
  const grow = (rooms: WishRoom[], k: number) => { for (const r of rooms) { if (r.area) r.area = near(r.area * k); else r.scale = near((r.scale ?? 1) * k * 10) / 10; } };
  /** Quelle pièce vient ensuite, avant la prochaine virgule ? */
  const ahead = (i: number): (Token & { k: 'room' }) | null => {
    for (let j = i + 1; j < toks.length; j++) {
      const t = toks[j];
      if (t.k === 'room') return t;
      if (t.k === 'stop' || t.k === 'sep' || t.k === 'and' || t.k === 'level' || t.k === 'area' || t.k === 'num' || t.k === 'home') return null;
    }
    return null;
  };

  toks.forEach((t, i) => {
    const prev = toks[i - 1], next = toks[i + 1];
    switch (t.k) {
      case 'stop': case 'sep': case 'and': case 'nor': {
        clause++;
        pend = t.k === 'nor' ? { no: pend.no } : pend.dont ? { dont: true } : {};
        if (t.k !== 'and') chain = [];
        if (t.k === 'stop') { adding = false; if (since) prefix = undefined; }
        // « Sur sous-sol avec garage et buanderie, 3 chambres » : la virgule remonte au jour.
        if (below && t.k !== 'and' && (t.k === 'stop' || !/[a-z]/.test(flat[t.s])) && since) { prefix = undefined; below = false; }
        break;
      }
      case 'the': pend.the = true; break;
      case 'dont': clause++; pend = { dont: true }; break;
      case 'no': pend.no = true; adding = false; break;
      case 'add':
        // « Une chambre de plus » : on vient de la dire, elle s'ajoute.
        if (before && here() && !ahead(i)) { const g = last!; for (const r of g.rooms) if (!wish.rooms.includes(r) || before) wish.rooms.push({ type: g.type }); found = true; } else adding = true;
        break;
      case 'num': {
        const room = ahead(i), said = here();
        // « Chambre 1 » : un numéro, pas un nombre ; « salon 2 chambres » : un nombre.
        if (said && !said.counted && prev?.k === 'room' && t.said && !(room && room.many)) break;
        if (room || next?.k === 'level' || pend.dont) { pend.count = t.n; pend.said = t.said; }
        break;
      }
      case 'area': case 'size': {
        const m2 = t.k === 'area' ? t.m2 : t.w * t.d, g = here(), room = ahead(i);
        if (m2 < 0.8 || m2 > 2000) break;
        found = true;
        const bare = (x: { rooms: WishRoom[] } | null) => !!x && (!!before || x.rooms.every((r) => r.area === undefined));
        // « 2 chambres de 11 et 12 m² » : une surface chacune, dans l'ordre.
        const several = last && last.rooms.length > 1 ? last.rooms : null;
        if (t.k === 'area' && t.more && several) { several.forEach((r, j) => setArea([r], [m2, ...t.more!][j] ?? m2)); shared = 2; break; }
        if (several && shared && last!.clause >= clause - 1) { if (shared < several.length) setArea(several.slice(shared), m2); shared++; break; }
        if (pend.dont && last) setArea(last.rooms.filter((r) => r.area === undefined).slice(0, pend.count ?? 1), m2);
        else if (g && bare(g) && fits(g.type, m2, 1.5)) { setArea(g.rooms, m2); shared = 1; }
        else if (room && homeClause !== clause && fits(room.type, m2, 1.5)) pend.area = m2;
        else if (last && homeClause !== clause && last.clause === clause - 1 && prev?.k === 'sep' && bare(last) && !(before && next === undefined) && fits(last.type, m2)) setArea(last.rooms, m2);
        else if (t.k === 'size') { wish.size = { w: t.w, d: t.d }; if (before) delete wish.area; } else { wish.area = m2; delete wish.size; }
        break;
      }
      case 'level': {
        const g = here();
        found = true;
        if (t.level > 0) wish.levels = Math.max(wish.levels ?? 1, t.level + 1);
        if (pend.dont && last) {
          // « Deux salles de bain dont une à l'étage » : l'autre n'y est pas.
          const some = last.rooms.slice(0, pend.count ?? 1);
          for (const r of last.rooms) r.level = some.includes(r) ? t.level : r.level ?? (t.level > 0 ? 0 : 1);
        } else if (pend.count && last && !ahead(i)) {
          // « Une chambre en bas et trois à l'étage ».
          const more = Array.from({ length: pend.count }, (): WishRoom => ({ type: last!.type, level: t.level }));
          wish.rooms.push(...more);
        } else if (g) {
          for (const r of g.rooms) r.level = t.level;
          if (t.level > 0) for (const r of chain) if (UPSTAIRS.includes(r.type)) r.level = t.level;
          if (t.level === 0) for (const r of chain) r.level ??= 0;
        } else if (t.here && ahead(i)) { prefix = t.level; since = -1; } else { prefix = t.level; since = 0; }
        pend = {};
        break;
      }
      case 'under': {
        found = true;
        if (pend.no) { wish.rooms = wish.rooms.filter((r) => r.level !== -1); pend = {}; break; }
        // « Sous-sol avec garage et buanderie » : la suite s'y trouve.
        const inside = next?.k === 'sep' && raw[next.s] !== ',' && raw[next.s] !== '\n' && ahead(i + 1);
        if (inside) { prefix = -1; since = 0; below = true; } else if (!wish.rooms.some((r) => r.level === -1)) wish.rooms.push({ type: 'storage', name: capital(raw.slice(t.s, t.e).replace(/^sur /i, '')), level: -1 });
        break;
      }
      case 'levels': wish.levels = t.n; found = true; homeClause = homeClause < 0 ? clause : homeClause; break;
      case 'home':
        homeClause = clause;
        if (t.bedrooms !== undefined) { wish.bedrooms = t.bedrooms; found = true; }
        if (t.flat) wish.flat = true;
        pend = {};
        break;
      case 'open': case 'shut': {
        const g = here(), room = ahead(i);
        const mine = (x?: RoomType) => x === 'kitchen' || x === 'living' || x === 'dining';
        if (mine(g?.type) || mine(room?.type) || (!g && !room && t.k === 'open')) { wish.open = t.k === 'open'; found = true; }
        break;
      }
      case 'more': case 'less': {
        const k = t.k === 'more' ? 1.3 : 0.77, g = here();
        found = true;
        if (g) grow(g.rooms, k);
        else if (ahead(i)) pend.grow = k;
        else if (before || wish.area) { const a = wish.area ?? now; if (a) { wish.area = Math.round(a * (t.k === 'more' ? 1.15 : 0.87)); delete wish.size; } }
        break;
      }
      case 'big': case 'small': case 'double': {
        const k = t.k === 'small' ? 0.75 : 1.35, g = here();
        // « Garage double », « grande cuisine ».
        if (t.k === 'double') { if (g?.type === 'garage') setArea(g.rooms, 34); else if (ahead(i)?.type === 'garage') pend.area = 34; } else if (ahead(i)) pend.scale = k;
        else if (g) for (const r of g.rooms) if (!r.area) r.scale = k;
        break;
      }
      case 'who': case 'word':
        if (taken.has(t)) break;
        if (ahead(i) && (t.k === 'who' || /'s$/.test(flat.slice(t.s, t.e)))) { pend.from ??= t.s; pend.who = true; } else if (t.k === 'word' && !pend.no) missed.push(raw.slice(t.s, t.e));
        break;
      case 'room': {
        found = true;
        const said = here(), n = Math.min(pend.count ?? (t.many && !pend.the && !pend.no ? 2 : 1), 9), type = t.type;
        const mine = wish.rooms.filter((r) => r.type === type);
        if (pend.no) {
          // « Enlève une chambre » : une seule s'en va, la dernière.
          if (pend.count === 1 && mine.length > 1 && !/^sans/.test(flat.slice(t.s - 12, t.s).trim())) wish.rooms.splice(wish.rooms.lastIndexOf(mine[mine.length - 1]), 1);
          else { wish.rooms = wish.rooms.filter((r) => r.type !== type); (wish.without ??= []).push(type); }
          if (type === 'bedroom') delete wish.bedrooms;
          last = null;
          break;
        }
        wish.without = (wish.without ?? []).filter((x) => x !== type);
        // « Salon cuisine » : une seule grande pièce de vie ; « salon salle à manger » aussi.
        if (said && prev?.k === 'room' && said.end === prev.e) {
          const pair = [said.type, type].sort().join();
          if (pair === 'kitchen,living') wish.open = true;
          else if (pair === 'dining,living') { const r = said.rooms[0]; r.type = 'living'; r.scale = 1.3; r.name = capital(raw.slice(said.from, t.e)); last = { ...said, type: 'living', end: t.e }; break; } else if (said.type === type && said.rooms.length === 1) { said.rooms[0].name = capital(raw.slice(said.from, t.e)); said.end = t.e; break; }
        }
        // Son nom, quand la personne en donne un qui dit quelque chose.
        const from = pend.from ?? t.s;
        let end = t.e, own = !!pend.who;
        // « Chambre de Léa », « chambre d'amis », « office for Paul » : ces mots font partie du nom.
        for (let j = i + 1; n === 1 && !t.many && j < toks.length; j++) {
          const w = toks[j], link = flat.slice(end, w.s);
          if ((w.k !== 'who' && w.k !== 'word') || w.e - from > 28 || !LINK.test(link) || (!french && !/for|of/.test(link))) break;
          taken.add(w); end = w.e; own = true;
        }
        const noun = raw.slice(from, end), name = n > 1 || t.many || (!own && PLAIN.test(plain(noun))) ? undefined : capital(noun);
        const level = prefix;
        if (since < 0) { prefix = undefined; since = 0; } else since++;
        const extra = { ...(pend.area ? { area: near(pend.area) } : {}), ...(pend.scale && !pend.area ? { scale: pend.scale } : {}), ...(level !== undefined ? { level } : {}) };
        let rooms: WishRoom[];
        if (pend.dont && last?.type === type) {
          // « Quatre chambres dont une suite parentale » : c'est l'une d'elles.
          rooms = last.rooms.filter((r) => !r.name).slice(0, n);
          for (const r of rooms) Object.assign(r, extra, name ? { name } : {});
        } else if (before && !adding && pend.said && mine.length) {
          // Une correction : « 3 chambres » dit combien il y en a en tout.
          for (const r of [...mine].reverse()) if (wish.rooms.filter((q) => q.type === type).length > n) wish.rooms.splice(wish.rooms.lastIndexOf(r), 1);
          while (wish.rooms.filter((q) => q.type === type).length < n) wish.rooms.push({ type });
          rooms = wish.rooms.filter((r) => r.type === type);
          for (const r of rooms) Object.assign(r, extra);
          if (type === 'bedroom') delete wish.bedrooms;
        } else if (!adding && n === 1 && mine.length && !(own && !pend.the && !mine.some((r) => r.name === name)) && (before || pend.the || ONLY_ONE.includes(type))) {
          // On reparle d'une pièce déjà dite.
          const r = mine.find((q) => name && q.name === name) ?? mine.find((q) => !q.name || !name) ?? mine[mine.length - 1];
          Object.assign(r, extra, own ? { name } : {});
          rooms = [r];
        } else {
          rooms = Array.from({ length: n }, (): WishRoom => ({ type, ...(name ? { name } : {}), ...extra }));
          wish.rooms.push(...rooms);
          if (t.half) wish.rooms.push({ type: 'toilet' });
          if (type === 'bedroom' && n > 1) delete wish.bedrooms;
          else if (before && adding && type === 'bedroom' && wish.bedrooms !== undefined) wish.bedrooms++;
        }
        if (pend.grow) grow(rooms, pend.grow);
        chain.push(...rooms);
        last = { rooms, type, clause, from, end, counted: !!pend.count };
        shared = extra.area ? 1 : 0;
        pend = {};
        break;
      }
      default:
    }
  });

  // Aux États-Unis, « first floor » est le rez-de-chaussée.
  if (/\b(?:first|1st) floor\b/.test(flat) && !wish.rooms.some((r) => r.level === 0) && (wish.rooms.some((r) => r.level === 2) || wish.rooms.some((r) => r.level === 1 && (r.type === 'living' || r.type === 'kitchen')))) {
    for (const r of wish.rooms) if (r.level && r.level > 0) r.level--;
    wish.levels = Math.max(1, (wish.levels ?? 2) - 1);
  }
  // Une cave est sous la maison ; celle d'un appartement est ailleurs dans l'immeuble.
  for (const r of [...wish.rooms]) if (r.type === 'storage' && r.level === undefined && /^(?:cave|cellar)/i.test(r.name ?? '')) {
    if (wish.flat) { wish.rooms.splice(wish.rooms.indexOf(r), 1); missed.push(r.name!.toLowerCase()); } else r.level = -1;
  }
  if (!wish.without?.length) delete wish.without;
  return { wish, found, missed: missed.filter((m, i) => missed.indexOf(m) === i), placed: PLACED.test(flat) };
}
