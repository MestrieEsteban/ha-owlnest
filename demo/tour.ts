/**
 * tour.ts — le moteur de la visite guidée.
 *
 * Il ne sait rien de la maison : le scénario (scenario.ts) lui fournit les
 * étapes, et la page les cibles à montrer. Chaque étape :
 *
 *  - prépare sa scène en entrant (`enter`) — point de vue, lampes, heure —,
 *    pour que ce qu'elle montre soit à l'écran et dans le bon état ;
 *  - pose l'encart à côté de ce qu'elle montre ;
 *  - attend le geste demandé (`doneOn`), puis explique ce qui vient de se
 *    passer (`success`). Elle ne saute jamais d'elle-même : on avance avec
 *    « Suivant », on revient avec « Précédent » ;
 *  - ou propose des boutons à elle (`choices` pour essayer, `actions` pour
 *    décider), quand la suite n'est pas la même pour tout le monde.
 */

export type DemoLang = 'fr' | 'en';
export type Text = Record<DemoLang, string>;

export type TourEvent = 'light' | 'orbit' | 'door' | 'room' | 'closed';

/** Un bouton de l'étape. `run` peut refuser (`false`) : il ne montre alors pas `done`. */
export interface TourAction {
  label: Text;
  run?: () => unknown;
  /** Ce que la visite fait elle-même : avancer, se fermer, mener à l'installation. */
  act?: 'next' | 'quit' | 'install';
  primary?: boolean;
  /** Ce que dit le bouton une fois la chose faite. */
  done?: Text;
}

export interface TourChoice { icon: string; label: Text; run: () => void }

export interface TourStep {
  /** Pour y aller directement (`open`). */
  id?: string;
  title?: Text;
  text: Text;
  /** Ce qui s'affiche une fois le geste fait : ce qu'il a déclenché. */
  success?: Text;
  /** Cible : un sélecteur CSS, ou le nom d'une cible fournie par la page. */
  focus?: string;
  /**
   * Dans un coin plutôt qu'à côté de sa cible, quand il cacherait ce qu'il
   * faut regarder : à gauche, ou à droite quand la gauche sert.
   */
  side?: 'corner' | 'right';
  /** Geste attendu. Sans lui, l'étape se lit et on passe. */
  doneOn?: TourEvent;
  /** Accueil et conclusion, au centre de l'écran. */
  center?: boolean;
  /** À essayer sur place, sans quitter l'étape ; une fonction quand il faut d'abord voir la maison. */
  choices?: TourChoice[] | (() => TourChoice[]);
  /** À la place de « Suivant ». */
  actions?: TourAction[];
  /** L'étape où mène le geste attendu, sans attendre « Suivant ». */
  jump?: string;
  /** Prépare la scène en entrant dans l'étape. */
  enter?: () => void;
}

const UI: Record<DemoLang, Record<string, string>> = {
  en: {
    next: 'Next', back: 'Back', quit: 'Quit the tour', alone: 'Explore on my own', again: 'Tour', step: 'Step', of: 'of', waiting: 'Your turn', later: 'Later',
  },
  fr: {
    next: 'Suivant', back: 'Précédent', quit: 'Quitter la visite', alone: 'Explorer seul', again: 'Visite', step: 'Étape', of: 'sur', waiting: 'À vous', later: 'Plus tard',
  },
};

const STYLE = `
  #tour {
    position: absolute; left: 16px; bottom: 16px; z-index: 9100; width: min(370px, calc(100vw - 32px)); /* devant l'éditeur, qui prend toute la page (9000) */
    background: rgba(13, 17, 23, 0.95); border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 14px;
    padding: 14px 16px 12px; box-shadow: 0 12px 34px rgba(0, 0, 0, 0.5); backdrop-filter: blur(6px);
    transition: opacity 0.2s;
  }
  #tour.moving { opacity: 0; pointer-events: none; }
  #tour.center {
    left: 50% !important; top: 50% !important; transform: translate(-50%, -50%);
    width: min(460px, calc(100vw - 32px)); padding: 26px 26px 20px; text-align: center; transition: opacity 0.25s;
  }
  #tour.hidden { opacity: 0; pointer-events: none; }
  #tour .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; font-size: 12px; color: var(--muted); }
  #tour .head b { color: var(--text); font-weight: 600; }
  #tour .bar { height: 3px; border-radius: 2px; background: rgba(255, 255, 255, 0.1); margin-bottom: 12px; overflow: hidden; }
  #tour .bar i { display: block; height: 100%; background: var(--accent); transition: width 0.3s; }
  #tour h2 { margin: 6px 0 10px; font-size: 21px; }
  #tour h3 { margin: 0 0 6px; font-size: 15px; }
  #tour .logo { width: 46px; height: 46px; filter: invert(1); }
  #tour p { margin: 0 0 12px; line-height: 1.5; }
  #tour.center p { margin-bottom: 20px; color: #cbd5e1; }
  #tour code { background: rgba(255, 255, 255, 0.08); padding: 1px 5px; border-radius: 4px; font-size: 0.92em; }
  #tour .task, #tour .done { display: flex; gap: 8px; align-items: flex-start; border-radius: 10px; padding: 9px 11px; margin-bottom: 12px; }
  #tour .task { background: rgba(108, 99, 255, 0.12); border: 1px solid rgba(108, 99, 255, 0.35); }
  #tour .done { background: rgba(34, 197, 94, 0.12); border: 1px solid rgba(34, 197, 94, 0.4); animation: tour-in 0.35s ease; }
  #tour .task .mdi { color: #a5a0ff; font-size: 18px; line-height: 1.2; }
  #tour .done .mdi { color: #4ade80; font-size: 18px; line-height: 1.2; }
  #tour .task p, #tour .done p { margin: 0; }
  #tour .row { display: flex; align-items: center; gap: 8px; }
  #tour .choices { display: grid; grid-template-columns: repeat(var(--n, 4), 1fr); gap: 6px; margin-bottom: 12px; }
  #tour .choices button { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 8px 2px; border-radius: 10px; font-size: 12px; }
  #tour .choices .mdi { font-size: 22px; line-height: 1.1; color: #a5a0ff; }
  #tour .choices .on { border-color: var(--accent); background: rgba(108, 99, 255, 0.2); }
  #tour i { color: #cbd5e1; }
  #tour.center .row { justify-content: center; flex-wrap: wrap; }
  #tour .grow { flex: 1; }
  #tour .link { background: none; border: none; color: var(--muted); padding: 5px 4px; font-size: 13px; }
  #tour .link:hover { color: var(--text); background: none; }
  #tour .primary { background: var(--accent); border-color: transparent; color: #fff; font-weight: 600; text-decoration: none; padding: 7px 14px; border-radius: 8px; }
  #tour .primary.ready { animation: tour-ready 1.6s ease-in-out infinite; }
  #tour .secondary { padding: 7px 12px; border-radius: 8px; }
  #tour.center .primary { padding: 10px 20px; }
  #tourBackdrop { position: absolute; inset: 0; z-index: 999; background: rgba(5, 8, 12, 0.55); transition: opacity 0.25s; }
  #tourBackdrop.hidden { opacity: 0; pointer-events: none; }
  #tourAgain { position: absolute; left: 16px; bottom: 16px; z-index: 998; }
  /* Un mode de la carte est ouvert, avec sa barre en bas : la visite lui laisse la place. */
  :has(> ha-3d-floorplan .ow-mode) > #tour, :has(> ha-3d-floorplan .ow-mode) > #tourAgain { opacity: 0; pointer-events: none; }
  .tour-focus { outline: 3px solid var(--accent) !important; outline-offset: 4px; border-radius: 10px; animation: tour-pulse 1.4s ease-in-out infinite; }
  @keyframes tour-pulse { 50% { outline-color: rgba(108, 99, 255, 0.15); } }
  @keyframes tour-ready { 50% { box-shadow: 0 0 0 6px rgba(108, 99, 255, 0.25); } }
  @keyframes tour-in { from { opacity: 0; transform: translateY(4px); } }
`;

export class Tour {
  private index = 0;
  private done = false;
  private box: HTMLDivElement;
  private backdrop: HTMLDivElement;
  private again: HTMLButtonElement;
  private focused: Element | null = null;
  private follow = 0;
  private lastPos = '';
  private lastTarget: number[] | null = null;
  private still = 0;

  constructor(
    private stage: HTMLElement,
    private lang: DemoLang,
    private steps: TourStep[],
    /** Cibles que seule la page sait trouver : ancres et commandes de la carte. */
    private targets: Record<string, () => Element | null | undefined>,
    private links: { install: string; logo: string },
  ) {
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);

    this.backdrop = document.createElement('div');
    this.backdrop.id = 'tourBackdrop';
    this.backdrop.className = 'hidden';
    this.box = document.createElement('div');
    this.box.id = 'tour';
    this.box.className = 'hidden';
    this.box.setAttribute('role', 'dialog');
    this.box.setAttribute('aria-live', 'polite');
    this.again = document.createElement('button');
    this.again.id = 'tourAgain';
    this.again.type = 'button';
    this.again.innerHTML = `<span class="mdi mdi-compass-outline"></span> ${UI[lang].again}`;
    this.again.hidden = true;
    this.again.addEventListener('click', () => this.go(1));
    stage.append(this.backdrop, this.box, this.again);
    window.addEventListener('resize', () => this.place(true));
  }

  /** `aside` : la visite reste à portée, sans s'imposer. */
  start(aside = false) {
    this.go(0);
    if (aside) this.close();
  }

  /** Va droit à une étape. */
  open(id: string) {
    this.go(Math.max(0, this.steps.findIndex((s) => s.id === id)));
  }

  /** S'efface sans rien proposer : le visiteur est occupé ailleurs. */
  hide() {
    this.close();
    this.again.hidden = true;
  }

  /** Signale un geste du visiteur : valide l'étape en cours s'il l'attendait. */
  notify(event: TourEvent) {
    const step = this.steps[this.index];
    if (this.box.classList.contains('hidden') || this.done || step?.doneOn !== event) return;
    if (step.jump) { this.open(step.jump); return; }
    this.done = true;
    this.render();
  }

  private go(index: number) {
    this.index = index;
    const step = this.steps[index];
    this.done = !step.doneOn;
    this.again.hidden = true;
    step.enter?.();
    this.render();
  }

  private act(act?: string) {
    if (act === 'next') this.index < this.steps.length - 1 ? this.go(this.index + 1) : this.close();
    else if (act === 'back') this.go(this.index - 1);
    else if (act === 'quit') this.close();
  }

  private close() {
    this.setFocus(null);
    this.box.classList.add('hidden');
    this.box.classList.remove('moving');
    this.backdrop.classList.add('hidden');
    this.again.hidden = false;
  }

  private render() {
    const step = this.steps[this.index];
    const ui = UI[this.lang];
    const L = this.lang;
    // L'accueil, la conclusion et ce qui suit la création ne comptent pas dans la progression.
    const counted = this.steps.filter((q) => !q.center && !q.jump), offered = typeof step.choices === 'function' ? step.choices() : step.choices ?? [];
    this.box.classList.toggle('center', !!step.center);
    this.backdrop.classList.toggle('hidden', !step.center);

    const actions = (step.actions ?? []).map((a, i) => (a.act === 'install'
      ? `<a class="${a.primary ? 'primary' : 'secondary'}" href="${this.links.install}">${a.label[L]}</a>`
      : `<button type="button" class="${a.primary ? 'primary' : 'secondary'}" data-action="${i}">${a.label[L]}</button>`)).join('');
    if (step.center) {
      this.box.innerHTML = `
        <img class="logo" src="${this.links.logo}" alt="" />
        <h2>${step.title?.[L] ?? ''}</h2>
        <p>${step.text[L]}</p>
        <div class="row">${actions}</div>
        <div class="row"><button type="button" class="link" data-act="quit">${ui.alone}</button></div>`;
    } else {
      const total = counted.length, at = counted.indexOf(step) + 1;
      const body = step.doneOn
        ? (this.done && step.success
            ? `<div class="done"><span class="mdi mdi-check-circle"></span><p>${step.success[L]}</p></div>`
            : `<div class="task"><span class="mdi mdi-gesture-tap"></span><p>${step.text[L]}</p></div>`)
        : `<p>${step.text[L]}</p>`;
      const choices = offered.map((c, i) => `<button type="button" data-choice="${i}"><span class="mdi ${c.icon}"></span>${c.label[L]}</button>`).join('');
      const forward = actions
        ? `<button type="button" class="link" data-act="quit">${ui.later}</button>${actions}`
        : step.jump ? ''
          : this.done
            ? `<button type="button" class="primary ${step.doneOn ? 'ready' : ''}" data-act="next">${ui.next}</button>`
            : `<span style="color:var(--muted);font-size:13px">${ui.waiting}</span>
               <button type="button" class="link" data-act="next">${ui.next} →</button>`;
      this.box.innerHTML = `
        ${at && total > 1 ? `<div class="head"><span>${ui.step} <b>${at}</b> ${ui.of} ${total}</span>
          <button type="button" class="link" data-act="quit">${ui.quit}</button></div>
        <div class="bar"><i style="width:${Math.round((at / total) * 100)}%"></i></div>` : ''}
        ${step.title ? `<h3>${step.title[L]}</h3>` : ''}
        ${body}
        ${choices ? `<div class="choices" style="--n: ${offered.length % 4 === 1 ? 3 : 4}">${choices}</div>` : ''}
        ${forward || at > 1 ? `<div class="row">
          ${at > 1 ? `<button type="button" class="secondary" data-act="back">${ui.back}</button>` : ''}
          <span class="grow"></span>${forward}
        </div>` : ''}`;
    }
    this.box.querySelectorAll<HTMLElement>('[data-act]').forEach((el) => el.addEventListener('click', () => this.act(el.dataset.act)));
    this.box.querySelectorAll<HTMLElement>('[data-choice]').forEach((el) => {
      el.addEventListener('click', () => {
        offered[Number(el.dataset.choice)].run();
        this.box.querySelectorAll('[data-choice]').forEach((o) => o.classList.toggle('on', o === el));
      });
    });
    this.box.querySelectorAll<HTMLElement>('[data-action]').forEach((el) => {
      const a = step.actions![Number(el.dataset.action)];
      el.addEventListener('click', () => void Promise.resolve(a.run?.()).then((ok) => {
        if (a.done && ok !== false) el.innerHTML = `<span class="mdi mdi-check"></span> ${a.done[L]}`;
        this.act(a.act);
      }));
    });
    this.box.classList.remove('hidden');
    // Le geste est fait : l'encart se range dans son coin, pour laisser voir ce qu'il a déclenché.
    this.setFocus(step.doneOn && this.done ? null : step.focus);
    this.place(true);
  }

  private setFocus(focus: string | undefined | null) {
    this.focused?.classList.remove('tour-focus');
    clearInterval(this.follow);
    this.focused = null;
    this.box.classList.remove('moving');
    if (!focus) return;
    const resolve = this.targets[focus] ?? (() => document.querySelector(focus));
    const refresh = () => {
      const el = resolve() ?? null;
      if (el !== this.focused) {
        this.focused?.classList.remove('tour-focus');
        this.focused = el;
        el?.classList.add('tour-focus');
      }
      // Tant que la cible se déplace vraiment (la caméra vole vers son point
      // de vue), l'encart s'efface plutôt que de lui courir après, et
      // réapparaît à sa place une fois la cible posée. Seuils distincts pour
      // s'effacer et réapparaître : un frémissement de quelques pixels ne doit
      // pas le faire clignoter.
      const r = el?.getBoundingClientRect();
      const pos = r ? [r.left, r.top] : null;
      const step = pos && this.lastTarget ? Math.hypot(pos[0] - this.lastTarget[0], pos[1] - this.lastTarget[1]) : 0;
      this.lastTarget = pos;
      if (step > 24) this.still = 0;
      else if (step < 4) this.still++;
      const hidden = this.box.classList.contains('moving');
      const settled = hidden ? this.still >= 3 : step <= 24;
      this.box.classList.toggle('moving', !settled);
      if (settled) this.place();
    };
    // Au départ, l'encart attend que sa cible soit posée : la caméra de
    // l'étape n'a souvent pas encore décollé, il apparaîtrait puis filerait.
    this.still = 0;
    this.lastTarget = null;
    this.box.classList.add('moving');
    refresh();
    // La cible peut bouger (caméra qui vole) ou être recréée (éditeur) : on la suit.
    this.follow = window.setInterval(refresh, 120);
  }

  /**
   * Place l'encart à côté de sa cible : dessous si elle est dans la moitié
   * haute, dessus sinon.
   * Sans cible visible, en bas à gauche. Ne bouge que pour un vrai changement,
   * pour ne pas trembler pendant que la caméra se pose.
   */
  private place(force = false) {
    const step = this.steps[this.index];
    let css = '';
    const el = this.focused;
    if (step.side === 'right') css = 'left:auto;right:16px;';
    else if (!step.center && step.side !== 'corner' && el?.isConnected) {
      const stage = this.stage.getBoundingClientRect();
      const t = el.getBoundingClientRect();
      const cx = t.left + t.width / 2;
      const cy = t.top + t.height / 2;
      const visible = t.width > 0 && cx > 0 && cx < innerWidth && cy > 0 && cy < stage.bottom;
      if (visible) {
        const box = this.box.getBoundingClientRect();
        const gap = 16;
        const m = 12;
        let left = cx - box.width / 2 - stage.left;
        let top = cy < stage.top + stage.height / 2 ? t.bottom + gap - stage.top : t.top - gap - box.height - stage.top;
        left = Math.min(Math.max(left, m), stage.width - box.width - m);
        top = Math.min(Math.max(top, m), stage.height - box.height - m);
        css = `left:${Math.round(left)}px;top:${Math.round(top)}px;bottom:auto;`;
      }
    }
    // Un écart de quelques pixels ne vaut pas un déplacement.
    if (!force && css && this.lastPos) {
      const [a, b] = [css, this.lastPos].map((s) => (s.match(/-?\d+/g) ?? []).map(Number));
      if (Math.abs(a[0] - b[0]) < 6 && Math.abs(a[1] - b[1]) < 6) return;
    }
    this.lastPos = css;
    this.box.style.cssText = css;
  }
}
