/**
 * ai/asks.ts — ce qu'on peut demander à une IA reliée, avec une phrase prête pour chaque chose.
 *
 * La liste suit la maison : pas de volets, pas de phrase sur les volets. Une
 * phrase ne cite aucune pièce, elle doit marcher partout.
 */
import type { StringKey } from '../i18n';

type States = Record<string, { state: string; attributes?: Record<string, unknown> } | undefined>;
export interface Ask { title: StringKey; phrase: StringKey }

export function asksFor(states: States): Ask[] {
  const ids = Object.keys(states), has = (d: string) => ids.some((id) => id.startsWith(`${d}.`));
  const senses = (domain: string, ...kinds: string[]) => ids.some((id) => id.startsWith(`${domain}.`) && kinds.includes(String(states[id]?.attributes?.device_class ?? '')));
  const light = has('light'), cover = has('cover'), door = senses('binary_sensor', 'door', 'window', 'opening', 'garage_door');
  const out: (Ask | false)[] = [
    (light || cover) && { title: 'askAuto', phrase: light && cover ? 'askAutoBoth' : light ? 'askAutoLight' : 'askAutoCover' },
    { title: 'askIdeas', phrase: 'helpIdeas' },
    light && { title: 'askMoment', phrase: 'askMomentSay' },
    (door || light) && { title: 'askScreen', phrase: door ? 'askScreenDoor' : 'askScreenLight' },
    { title: 'askHome', phrase: 'askHomeSay' },
    senses('sensor', 'temperature') && { title: 'askQuestion', phrase: 'askQuestionSay' },
    { title: 'askWhere', phrase: 'askWhereSay' },
  ];
  return out.filter((x): x is Ask => !!x);
}
