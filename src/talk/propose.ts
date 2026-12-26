/**
 * talk/propose.ts — dire ce qui va se faire, avant de le faire.
 *
 * L'IA a proposé ; la carte l'écrit elle-même, avec les vrais noms, pour que le
 * oui porte sur ce qui sera envoyé et pas sur ce que l'IA en raconte.
 */
import { t } from '../i18n';
import { plain, type Act, type Order } from './understand';
import type { Words } from '../auto/routine';

const VERB: Record<Act, () => string> = {
  on: () => t('autoThenOn'), off: () => t('autoThenOff'), open: () => t('autoThenOpen'), close: () => t('autoThenClose'), lock: () => t('autoThenLock'), unlock: () => t('helpUnlock'),
  play: () => t('autoThenPlay'), pause: () => t('autoThenPause'), mute: () => t('helpMute'), start: () => t('autoThenStart'), dock: () => t('autoThenDock'), up: () => t('helpUp'), down: () => t('helpDown'), set: () => t('autoThenHeat'),
};

/** « Éteindre Lampadaire et Plafonnier, régler Volet à 40 % ? » */
export function proposed(orders: Order[], w: Words): string {
  const all = orders.map((o) => {
    if (o.type === 'run') return `${t('autoThenRun')} ${w.name(o.entity)}`;
    if (o.type !== 'do') return '';
    const names = o.entities.map(w.name), who = names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} ${t('autoAnd')} ${names[names.length - 1]}`;
    const heat = o.entities.some((id) => id.startsWith('climate.')), at = o.value === undefined ? '' : ` ${t(heat ? 'autoAtDegrees' : 'autoAtPercent').replace('{n}', String(o.value))}`;
    return `${o.color && o.value === undefined ? t('helpColor') : VERB[o.act]()} ${who}${at}`;
  }).filter(Boolean).join(', ');
  return `${all.charAt(0).toUpperCase()}${all.slice(1)}${t('helpAsk')}`;
}

const YES = /^(?:oui|ouais|ok|okay|d accord|vas y|allez|c est bon|cree la|fais le|yes|yeah|yep|sure|do it|go ahead|create it)(?: (?:oui|vas y|merci|please|cree la|fais le|c est bon|do it))*$/, NO = /^(?:non|nan|annule|laisse(?: tomber)?|no|nope|cancel|never mind)(?: merci| thanks?)?$/;
/** Un oui ou un non franc, et rien d'autre. */
export function fair(words: string): 'yes' | 'no' | null {
  const s = plain(words).trim();
  return YES.test(s) ? 'yes' : NO.test(s) ? 'no' : null;
}
