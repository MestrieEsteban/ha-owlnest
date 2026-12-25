/**
 * La place du soleil et de la lune à un instant et un endroit donnés.
 *
 * Home Assistant n'enregistre pas la hauteur du soleil dans son historique :
 * pour revoir une journée, on la recalcule. Formules courtes de l'almanach
 * astronomique, justes au dixième de degré près pour le soleil, à deux degrés
 * près pour la lune : bien assez pour une ombre.
 */
const RAD = Math.PI / 180;
/** Jours depuis le 1er janvier 2000 à midi. */
const days = (at: number) => at / 86_400_000 - 10_957.5;

export interface SunPlace {
  /** Hauteur au-dessus de l'horizon, en degrés ; négative la nuit. */
  elevation: number;
  /** Direction, en degrés depuis le nord, vers l'est. */
  azimuth: number;
  /** L'instant, pour savoir s'il restait de la neige. */
  at?: number;
}

/** `at` : un instant, en millisecondes (Date.now()). */
export function sunAt(at: number, latitude: number, longitude: number): SunPlace {
  const n = days(at), g = (357.528 + 0.9856003 * n) * RAD;
  return seenFrom(n, (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, 0, latitude, longitude);
}

/** La lune, au même instant. */
export function moonAt(at: number, latitude: number, longitude: number): SunPlace {
  const n = days(at);
  const lambda = (218.316 + 13.176396 * n + 6.289 * Math.sin((134.963 + 13.064993 * n) * RAD)) * RAD;
  return seenFrom(n, lambda, 5.128 * Math.sin((93.272 + 13.22935 * n) * RAD) * RAD, latitude, longitude);
}

/** D'une longitude et d'une latitude sur l'écliptique à un point du ciel d'ici. */
function seenFrom(n: number, lambda: number, beta: number, latitude: number, longitude: number): SunPlace {
  const tilt = (23.439 - 4e-7 * n) * RAD;
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(lambda) - Math.tan(beta) * Math.sin(tilt), Math.cos(lambda));
  const declination = Math.asin(Math.sin(beta) * Math.cos(tilt) + Math.cos(beta) * Math.sin(tilt) * Math.sin(lambda));
  const sidereal = (18.697374558 + 24.06570982441908 * n) * 15 + longitude;
  const hour = sidereal * RAD - ascension;
  const lat = latitude * RAD;
  let elevation = Math.asin(Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hour)) / RAD;
  const azimuth = Math.atan2(-Math.sin(hour), Math.tan(declination) * Math.cos(lat) - Math.sin(lat) * Math.cos(hour)) / RAD;
  // L'atmosphère relève le soleil d'un demi-degré à l'horizon.
  if (elevation > -1) elevation += 1.02 / Math.tan((elevation + 10.3 / (elevation + 5.11)) * RAD) / 60;
  return { elevation, azimuth: (azimuth + 360) % 360 };
}

/**
 * De quel côté de la maison : un point du ciel ramené dans la scène, à une
 * distance de 1. Le plan se lit comme une carte, le haut (−z) regarde vers
 * `facing` : au nord si on ne dit rien, l'est est alors à droite (+x).
 */
export function towards(place: SunPlace, facing = 0): { x: number; y: number; z: number } {
  const a = (place.azimuth - facing) * RAD, e = place.elevation * RAD;
  return { x: Math.sin(a) * Math.cos(e), y: Math.sin(e), z: -Math.cos(a) * Math.cos(e) };
}
