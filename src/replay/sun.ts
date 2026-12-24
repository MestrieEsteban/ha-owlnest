/**
 * La place du soleil à un instant et un endroit donnés.
 *
 * Home Assistant n'enregistre pas la hauteur du soleil dans son historique :
 * pour revoir une journée, on la recalcule. Formules courtes de l'almanach
 * astronomique, justes au dixième de degré près : bien assez pour une ombre.
 */
const RAD = Math.PI / 180;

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
  const n = at / 86_400_000 - 10_957.5; // jours depuis le 1er janvier 2000 à midi
  const g = (357.528 + 0.9856003 * n) * RAD;
  const lambda = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = (23.439 - 4e-7 * n) * RAD;
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(lambda), Math.cos(lambda));
  const declination = Math.asin(Math.sin(tilt) * Math.sin(lambda));
  const sidereal = (18.697374558 + 24.06570982441908 * n) * 15 + longitude;
  const hour = sidereal * RAD - ascension;
  const lat = latitude * RAD;
  let elevation = Math.asin(Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hour)) / RAD;
  const azimuth = Math.atan2(-Math.sin(hour), Math.tan(declination) * Math.cos(lat) - Math.sin(lat) * Math.cos(hour)) / RAD;
  // L'atmosphère relève le soleil d'un demi-degré à l'horizon.
  if (elevation > -1) elevation += 1.02 / Math.tan((elevation + 10.3 / (elevation + 5.11)) * RAD) / 60;
  return { elevation, azimuth: (azimuth + 360) % 360 };
}
