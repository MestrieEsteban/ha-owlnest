/**
 * sharpness.ts — un peu moins net pendant qu'on tourne, pour que ça suive.
 *
 * Sur une tablette, c'est le nombre de points à colorier qui coûte : à 60 % de
 * la netteté, il y en a presque trois fois moins. L'œil ne le voit pas sur une
 * image qui bouge, alors qu'il voit très bien une image qui saccade. Dès que
 * la maison s'arrête, elle redevient nette.
 *
 * Rien n'est réglé d'avance : on mesure. Un appareil qui suit n'y perd rien, et
 * si la netteté n'était pas en cause (trop d'objets, un processeur lent), on la
 * rend tout de suite.
 */

/** Parts de la netteté choisie dans les réglages. */
const STEPS = [1, 0.8, 0.65, 0.5];
/** Images mesurées avant de décider : un quart de seconde environ. */
const SAMPLE = 8;
/** Au-delà, ce n'est pas le rythme, c'est un accroc (chargement, retour sur l'onglet). */
const HICCUP = 400;
/** Une image sur deux manquée : là, ça se voit. */
const SLOW = 1.45;
/** Le temps de repos avant de redevenir nette, pour ne pas clignoter entre deux gestes. */
const REST = 220;
/** De temps en temps, on retente un cran plus net. */
const AGAIN = 60_000;

export class Sharpness {
  private at = 0;
  private gaps: number[] = [];
  private skip = 2;
  private movedAt = -Infinity;
  private changedAt = -Infinity;
  /** Le rythme juste avant d'avoir baissé, pour vérifier que cela a servi. */
  private before: number | null = null;
  /** Baisser ne change rien ici : on n'y touche plus. */
  private useless = false;

  /** Autres réglages de qualité : on recommence à zéro. */
  reset() {
    this.at = 0;
    this.gaps = [];
    this.skip = 2;
    this.before = null;
    this.useless = false;
    this.movedAt = this.changedAt = -Infinity;
  }

  /**
   * À chaque image. `gap` : le temps écoulé depuis la précédente (`Infinity` :
   * image à ne pas compter) ; `want` : celui qu'on vise ; les deux en
   * millisecondes. Rend la part de netteté à appliquer.
   */
  step(moving: boolean, gap: number, want: number, now: number): number {
    if (!moving) {
      if (now - this.movedAt < REST) return STEPS[this.at];
      this.gaps = [];
      this.skip = 2;
      this.before = null;
      return 1;
    }
    this.movedAt = now;
    // Les premières images d'un geste paient encore ce qui précède.
    if (this.skip > 0) this.skip--;
    else if (gap < HICCUP) this.gaps.push(gap);
    if (this.gaps.length >= SAMPLE) this.judge(want, now);
    return STEPS[this.at];
  }

  private judge(want: number, now: number) {
    const sorted = [...this.gaps].sort((a, b) => a - b), pace = sorted[sorted.length >> 1];
    this.gaps = [];
    if (this.useless) return;
    if (this.before !== null) {
      const gained = pace < this.before * 0.93;
      this.before = null;
      if (!gained) { this.useless = true; this.at = 0; return; }
    }
    if (pace > want * SLOW && this.at < STEPS.length - 1) {
      this.before = pace;
      this.at++;
      this.changedAt = now;
      // Le changement lui-même prend une image.
      this.skip = 1;
    } else if (pace < want * 1.15 && this.at > 0 && now - this.changedAt > AGAIN) {
      this.at--;
      this.changedAt = now;
      this.skip = 1;
    }
  }
}
