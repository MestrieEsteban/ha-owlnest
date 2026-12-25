/**
 * scenario.ts — le scénario de la visite : une soirée chez vous, puis chez
 * vous pour de vrai.
 *
 * D'abord ce que voit l'habitant (la maison, la lumière, une porte qui
 * s'ouvre, le ciel qui change), ensuite sa propre maison : une phrase, et la
 * carte la construit devant lui. Il repart avec un lien, à coller dans son
 * Home Assistant. Chaque étape prépare sa scène (point de vue, lampes, heure)
 * pour que ce qu'elle montre soit à l'écran.
 */

import type { TourStep } from './tour';
import { SENTENCE } from './home';

export interface ScenarioContext {
  /** Montre toute la maison, sous son meilleur angle. */
  overview(): void;
  /** Place le soleil à une heure de la journée. */
  setHour(hour: number): void;
  setWeather(state: string): void;
  /** Force l'état d'une entité (lampe éteinte, porte fermée…). */
  setState(entityId: string, on: boolean): void;
  /** Regarde un endroit de la maison : la télé, le linge, la façade. */
  look(at: Sight): void;
  /** Quelque chose se met en marche dans la maison, et le reste s'arrête. */
  play(what: 'film' | 'robot' | 'laundry' | 'shutters' | null): void;
  /** Referme l'éditeur s'il est ouvert. */
  home(): void;
  /** Ouvre « Crée ta maison ». */
  create(): void;
  /** Ce que propose « Explorer », dans la carte. */
  explore(id: string): void;
  /** Une chose qui n'existe qu'en hiver a sa place dans la visite. */
  has(id: string): boolean;
  /** Copie le lien de la maison dessinée ; faux si le navigateur le refuse. */
  copyLink(): Promise<boolean>;
}

export type Sight = 'tv' | 'floor' | 'laundry' | 'street';

/** L'étape « Et la vôtre ? » : l'en-tête de la page y mène aussi. */
export const YOURS = 'yours';
/** Les étapes d'une maison qu'on vient de dessiner. */
export const TOUCH = 'touch', TAKE = 'take';

const CREATE = { en: 'Draw my home', fr: 'Dessiner ma maison' };

export function scenario(ctx: ScenarioContext, shared: boolean): TourStep[] {
  const evening = (hour: number) => { ctx.home(); ctx.setWeather('partlycloudy'); ctx.setHour(hour); };
  const welcome: TourStep = shared
    ? {
        center: true,
        title: { en: 'Welcome to this home', fr: 'Bienvenue dans cette maison' },
        text: {
          en: 'Someone drew it with <b>Owlnest</b>, the live 3D floorplan for Home Assistant, and shared it with you. Turn around it, tap its lamps, visit its rooms.',
          fr: 'Quelqu’un l’a dessinée avec <b>Owlnest</b>, la maison en 3D vivante pour Home Assistant, et la partage avec vous. Tournez autour, touchez ses lampes, visitez ses pièces.',
        },
        enter: () => evening(19.2),
        actions: [{ label: { en: 'Visit it', fr: 'La visiter' }, act: 'quit', primary: true }, { label: { en: 'Draw mine', fr: 'Dessiner la mienne' }, run: ctx.create }],
      }
    : {
        center: true,
        title: { en: 'Welcome to Owlnest', fr: 'Bienvenue dans Owlnest' },
        text: {
          en: 'Your home in live 3D for Home Assistant. Below is the <b>real card</b>, connected to a simulated home. Spend an evening in it, then <b>draw your own</b>: one sentence is enough.',
          fr: 'Votre maison en 3D vivante pour Home Assistant. Ci-dessous, la <b>vraie carte</b>, branchée sur une maison simulée. Passez-y une soirée, puis <b>dessinez la vôtre</b> : une phrase suffit.',
        },
        enter: () => evening(18.6),
        actions: [{ label: { en: 'Start the tour', fr: 'Commencer la visite' }, act: 'next', primary: true }, { label: CREATE, run: ctx.create }],
      };

  const steps: TourStep[] = [
    welcome,
    {
      title: { en: 'Your home, in 3D', fr: 'Votre maison, en 3D' },
      text: {
        en: '<b>Drag</b> to turn around the house. <b>Scroll</b> or <b>pinch</b> to zoom.',
        fr: '<b>Glissez</b> pour tourner autour de la maison. <b>Molette</b> ou <b>pincement</b> pour zoomer.',
      },
      success: {
        en: 'Your whole home, from every angle: zoom into a room to see it up close.',
        fr: 'Toute votre maison, sous tous les angles : zoomez sur une pièce pour la voir de près.',
      },
      doneOn: 'orbit',
      enter: () => { evening(18.6); ctx.overview(); },
    },
    {
      title: { en: 'Lights that follow your lamps', fr: 'Des lumières qui suivent vos lampes' },
      text: {
        en: 'Night is falling. <b>Tap the bedside lamp</b> to switch it on.',
        fr: 'La nuit tombe. <b>Touchez la lampe de chevet</b> pour l’allumer.',
      },
      success: {
        en: 'The 3D light follows the real lamp: on/off, <b>colour</b> and <b>brightness</b>. A long press opens its settings in Home Assistant.',
        fr: 'La lumière 3D suit la vraie lampe : allumage, <b>couleur</b> et <b>intensité</b>. Un appui long ouvre ses réglages dans Home Assistant.',
      },
      focus: 'lamp',
      doneOn: 'light',
      enter: () => { evening(20.6); ctx.overview(); ctx.setState('light.bedside', false); },
    },
    {
      title: { en: 'A door that opens, and a rule', fr: 'Une porte qui s’ouvre, et une règle' },
      text: {
        en: 'Someone is coming home. <b>Tap the front door sensor</b>, as if it opened.',
        fr: 'Quelqu’un rentre. <b>Touchez le capteur de la porte d’entrée</b>, comme si elle s’ouvrait.',
      },
      success: {
        en: 'The door swings open in 3D, and a <b>rule</b> took over: the camera flew to the entrance, its light came on and an alert showed up. You write it in the card: <b>when… if… then…</b>, no code.',
        fr: 'La porte pivote en 3D, et une <b>règle</b> a pris le relais : la caméra vole vers l’entrée, sa lumière s’allume et une alerte s’affiche. Elle s’écrit dans la carte, en <b>quand… si… alors…</b>, sans code.',
      },
      focus: 'door',
      doneOn: 'door',
      enter: () => { evening(20.6); ctx.setState('binary_sensor.front_door', false); ctx.setState('light.entrance', false); ctx.overview(); },
    },
    {
      title: { en: 'Room by room', fr: 'Pièce par pièce' },
      text: {
        en: '<b>Tap a room</b> in the bar at the top to go there.',
        fr: '<b>Touchez une pièce</b> dans la barre du haut pour y aller.',
      },
      success: {
        en: 'Its devices are listed next to it: lamps, sensors, sockets. “Whole house” takes you back.',
        fr: 'Ses appareils sont listés à côté : lampes, capteurs, prises. « Toute la maison » vous ramène.',
      },
      focus: 'rooms',
      doneOn: 'room',
      enter: () => { evening(20.6); ctx.setState('binary_sensor.front_door', false); ctx.overview(); },
    },
    {
      title: { en: 'It lives with you', fr: 'Elle vit avec vous' },
      text: {
        en: 'When something runs at home, you <b>see it run</b> here. Nothing to set up. Start one:',
        fr: 'Ce qui marche chez vous, vous le <b>voyez marcher</b> ici. Sans rien régler. Lancez-en un :',
      },
      side: 'corner',
      choices: [
        { icon: 'mdi-movie-open-outline', label: { en: 'Film', fr: 'Film' }, run: () => { ctx.setHour(22.4); ctx.play('film'); ctx.look('tv'); } },
        { icon: 'mdi-robot-vacuum', label: { en: 'Robot', fr: 'Robot' }, run: () => { ctx.setHour(13); ctx.play('robot'); ctx.look('floor'); } },
        { icon: 'mdi-washing-machine', label: { en: 'Laundry', fr: 'Linge' }, run: () => { ctx.setHour(13); ctx.play('laundry'); ctx.look('laundry'); } },
        { icon: 'mdi-window-shutter', label: { en: 'Shutters', fr: 'Volets' }, run: () => { ctx.setHour(18.8); ctx.play('shutters'); ctx.look('street'); } },
      ],
      enter: () => { evening(22.4); ctx.setState('binary_sensor.front_door', false); ctx.play('film'); ctx.look('tv'); },
    },
    {
      title: { en: 'The sky outside your window', fr: 'Le ciel de votre fenêtre' },
      text: {
        en: 'The sun follows the time, the sky follows your weather. Try it:',
        fr: 'Le soleil suit l’heure, le ciel suit votre météo. Essayez :',
      },
      side: 'corner',
      choices: [
        { icon: 'mdi-weather-sunny', label: { en: 'Noon', fr: 'Midi' }, run: () => { ctx.setWeather('sunny'); ctx.setHour(13); } },
        { icon: 'mdi-weather-sunset', label: { en: 'Evening', fr: 'Soir' }, run: () => { ctx.setWeather('partlycloudy'); ctx.setHour(19.4); } },
        { icon: 'mdi-weather-snowy', label: { en: 'Snow', fr: 'Neige' }, run: () => { ctx.setWeather('snowy'); ctx.setHour(15); } },
        { icon: 'mdi-weather-lightning-rainy', label: { en: 'Storm', fr: 'Orage' }, run: () => { ctx.setWeather('lightning-rainy'); ctx.setHour(21); } },
      ],
      enter: () => { ctx.home(); ctx.overview(); ctx.play(null); ctx.setState('binary_sensor.front_door', false); ctx.setWeather('snowy'); ctx.setHour(15); },
    },
    {
      title: { en: 'Look at it another way', fr: 'La regarder autrement' },
      text: {
        en: 'All of this is in the card, under <b>Explore</b>. Try what you like, the tour waits for you.',
        fr: 'Tout ceci est dans la carte, sous <b>Explorer</b>. Essayez ce qui vous tente, la visite vous attend.',
      },
      side: 'corner',
      choices: () => [
        { icon: 'mdi-walk', label: { en: 'Walk in', fr: 'Entrer' }, run: () => ctx.explore('visit') },
        { icon: 'mdi-history', label: { en: 'Yesterday', fr: 'Hier' }, run: () => ctx.explore('replay') },
        { icon: 'mdi-clock-fast', label: { en: 'Tomorrow', fr: 'Demain' }, run: () => ctx.explore('tomorrow') },
        { icon: 'mdi-message-text-outline', label: { en: 'Talk', fr: 'Parler' }, run: () => ctx.explore('talk') },
        { icon: 'mdi-lightbulb-on-outline', label: { en: 'Moods', fr: 'Ambiances' }, run: () => ctx.explore('moods') },
        { icon: 'mdi-thermometer', label: { en: 'Heat', fr: 'Chaleur' }, run: () => ctx.explore('layers') },
        { icon: 'mdi-link-variant', label: { en: 'Link', fr: 'Relier' }, run: () => ctx.explore('autos') },
        { icon: 'mdi-printer-3d-nozzle-outline', label: { en: '3D print', fr: 'Imprimer' }, run: () => ctx.explore('print') },
        ...(ctx.has('christmas') ? [{ icon: 'mdi-pine-tree', label: { en: 'Christmas', fr: 'Noël' }, run: () => ctx.explore('christmas') }] : []),
      ],
      enter: () => { evening(18.6); ctx.overview(); ctx.setState('binary_sensor.front_door', false); },
    },
    {
      id: YOURS,
      title: { en: 'And your home?', fr: 'Et la vôtre ?' },
      text: shared ? {
        en: 'One sentence is enough, or a photo of your floor plan: your home gets built in front of you, furnished. Then send your own link.',
        fr: 'Une phrase suffit, ou une photo de votre plan : votre maison se construit devant vous, meublée. Envoyez ensuite votre propre lien.',
      } : {
        en: `Nobody drew this house. It comes from one sentence:<br><i>“${SENTENCE.en}”</i><br>Write yours, or show a photo of your floor plan: it gets built in front of you, furnished.`,
        fr: `Personne n’a dessiné cette maison. Elle vient d’une phrase :<br><i>« ${SENTENCE.fr} »</i><br>Écrivez la vôtre, ou montrez une photo de votre plan : elle se construit devant vous, meublée.`,
      },
      side: 'corner',
      actions: [{ label: CREATE, run: ctx.create, primary: true }],
      enter: () => { evening(18.6); ctx.overview(); },
    },
    {
      id: TOUCH,
      title: { en: 'It is yours', fr: 'Elle est à vous' },
      text: {
        en: '<b>Pull a wall</b>, <b>move a piece of furniture</b>: the 3D follows. When you like it, tap <b>Done</b>.',
        fr: '<b>Tirez un mur</b>, <b>déplacez un meuble</b> : la 3D suit. Quand elle vous plaît, touchez <b>Terminé</b>.',
      },
      focus: 'planDone',
      side: 'right',
      doneOn: 'closed',
      jump: TAKE,
    },
    {
      id: TAKE,
      center: true,
      title: { en: 'Take it home', fr: 'Emportez-la' },
      text: {
        en: 'Your whole home fits in a link. In Home Assistant, <b>install Owlnest</b>, tap “Create my home” and <b>paste the link</b>: it is there, with your real lamps in their rooms. You can also send it to a friend.',
        fr: 'Toute votre maison tient dans un lien. Dans Home Assistant, <b>installez Owlnest</b>, touchez « Créer ma maison » et <b>collez le lien</b> : la voilà, avec vos vraies lampes dans leurs pièces. Vous pouvez aussi l’envoyer à un ami.',
      },
      enter: () => { ctx.home(); ctx.setWeather('partlycloudy'); ctx.setHour(20.3); },
      actions: [
        { label: { en: 'Copy the link to my home', fr: 'Copier le lien de ma maison' }, run: ctx.copyLink, done: { en: 'Link copied', fr: 'Lien copié' }, primary: true },
        { label: { en: 'Install Owlnest', fr: 'Installer Owlnest' }, act: 'install' },
      ],
    },
  ];
  // Une maison reçue par un lien n'a ni la lampe de chevet ni la porte de la démo.
  return shared ? steps.filter((s) => s === welcome || s.id || s.choices) : steps;
}
