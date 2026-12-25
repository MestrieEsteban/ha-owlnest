/**
 * card/own-sky.ts — le soleil et la météo de chez soi, trouvés tout seuls.
 *
 * Home Assistant sait déjà où est le soleil et quel temps il fait : une maison
 * qu'on vient de dessiner vit avec le vrai ciel sans qu'on ait rien à régler.
 */
type States = Record<string, { state: string; attributes?: Record<string, unknown> }>;

/** La météo posée par Home Assistant à son installation porte le nom du logement. */
const INSTALLED = /^weather\.(forecast_.+|home|maison)$/;

export function ownSky(states: States): { sun?: string; weather?: string } {
  const ids = Object.keys(states), sun = states['sun.sun'] ? 'sun.sun' : ids.find((id) => id.startsWith('sun.'));
  const rank = (id: string) => {
    const s = states[id];
    return (s.state === 'unavailable' || s.state === 'unknown' ? 4 : 0) + (INSTALLED.test(id) ? 0 : 2) + (s.attributes?.supported_features ? 0 : 1);
  };
  const weather = ids.filter((id) => id.startsWith('weather.')).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))[0];
  return { ...(sun ? { sun } : {}), ...(weather ? { weather } : {}) };
}
