/**
 * export/print-mode.ts — la maison sur le plateau d'une imprimante 3D.
 *
 * On choisit une taille, on voit les morceaux monter couche par couche sur un
 * plateau à la bonne échelle (une pièce de 2 € à côté), et on télécharge un
 * fichier qui s'ouvre tel quel dans son logiciel d'impression.
 *
 * Une scène à part, dessinée à la place de la maison : elle ne touche ni à ses
 * lumières, ni à ses shaders.
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { floorViews } from '../plan/floors';
import { t, tn, getLang } from '../i18n';
import { icon } from '../ui/icons';
import { saveFile } from '../ui/save-file';
import { arrange, printPieces, scalesFor, standing, type Placed, type PrintPiece } from './print';
import { shapeOf, type Shape } from './relief';
import { fileName, stlFiles, threeMf } from './files';

export interface PrintModeHost {
  root: HTMLElement;
  /** Montre cette scène à la place de la maison, cadrée sur `box` ; `null` : la maison revient. */
  stage: (scene: THREE.Scene | null, box: THREE.Box3 | null) => void;
  render: () => void;
  raise: (px: number) => void;
  close: () => void;
  /** L'envergure de la maison : la scène d'impression prend la même taille à l'écran. */
  span: number;
  /** Pas d'animation : l'appareil le demande, ou peine à suivre. */
  still: boolean;
}

const BEDS = [180, 210, 220, 256, 300, 350], BED_KEY = 'owlnest-print-bed', PLASTIC = '#e9e4da', RISE = 4.2;
const SIZES = ['printBig', 'printMid', 'printSmall'] as const;

/** Un petit dessin sur une face plate : le quadrillage du plateau, une étiquette, la pièce de monnaie. */
function drawn(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d')!);
  const x = new THREE.CanvasTexture(c);
  x.colorSpace = THREE.SRGBColorSpace;
  x.anisotropy = 8;
  return x;
}

export class PrintMode {
  readonly scene = new THREE.Scene();
  private readonly bar = document.createElement('div');
  private readonly sizes = document.createElement('div');
  private readonly parts = document.createElement('div');
  private readonly facts = document.createElement('small');
  private readonly go = document.createElement('button');
  private readonly raw = document.createElement('button');
  private readonly size: ResizeObserver | null;
  private readonly bench = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly beam = new THREE.Mesh();
  private readonly grow = { value: 0 };
  private readonly key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); this.host.close(); };
  private readonly plastic: THREE.MeshStandardMaterial;
  private readonly wrong: THREE.MeshStandardMaterial;
  private readonly sun = new THREE.DirectionalLight('#fff4e2', 2.3);
  /** Un millimètre imprimé, en unités de la scène. */
  private readonly k: number;
  private shapes = new Map<string, Shape>();
  private bed: number;
  private rank = 1;
  private low = false;
  private furniture = true;
  private readonly off = new Set<string>();
  private pieces: PrintPiece[] = [];
  private placed: Placed[] = [];
  private readonly made = new Map<string, PrintPiece[]>();
  private tall = 1;
  private time = 0;
  private gone = false;
  /** L'ombre a changé : la carte la recalcule à la prochaine image. */
  shadow = true;

  constructor(private readonly host: PrintModeHost, private readonly plan: PlanDoc) {
    const saved = Number(localStorage.getItem(BED_KEY));
    this.bed = BEDS.includes(saved) ? saved : 220;
    this.k = host.span / 220;
    this.plastic = this.filament(PLASTIC);
    this.wrong = this.filament('#e5484d');
    this.furnish();
    host.root.append(this.build());
    this.size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => host.raise(this.bar.offsetHeight + 12));
    this.size?.observe(this.bar);
    window.addEventListener('keydown', this.key, true);
    this.slice(true);
    // Les meubles arrivent un instant après : leurs modèles sont déjà là, il faut lire leurs formes.
    const models = [...new Set(floorViews(plan).flatMap((v) => standing(v.doc).map((i) => i.model)))];
    void Promise.all(models.map(async (m) => { const s = await shapeOf(m); if (s) this.shapes.set(m, s); })).then(() => { if (this.gone || !this.shapes.size) return; this.made.clear(); this.slice(false); });
  }

  private filament(color: string): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, toneMapped: false });
    m.onBeforeCompile = (s) => {
      s.uniforms.uGrow = this.grow;
      s.vertexShader = `varying float vLayer;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLayer = position.z;');
      s.fragmentShader = `varying float vLayer;\nuniform float uGrow;\n${s.fragmentShader}`
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (vLayer > uGrow) discard;')
        // Les couches se devinent de près, et la dernière posée est encore chaude.
        .replace('#include <color_fragment>', '#include <color_fragment>\n  float owlSeen = clamp(0.5 / max(fwidth(vLayer / 0.4), 0.001) - 1.0, 0.0, 1.0);\n  diffuseColor.rgb *= 1.0 - 0.1 * owlSeen * smoothstep(0.55, 1.0, abs(fract(vLayer / 0.4) - 0.5) * 2.0);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vec3(1.0, 0.42, 0.12) * smoothstep(uGrow - 0.7, uGrow, vLayer) * step(uGrow, 1e4) * 0.8;');
    };
    return m;
  }

  /** La table, les lumières et la tête d'impression. */
  private furnish() {
    const { scene, sun, bench, head } = this, k = this.k;
    scene.background = new THREE.Color('#272c37');
    scene.add(new THREE.HemisphereLight('#dfe9ff', '#3a3f4a', 1.15));
    const fill = new THREE.DirectionalLight('#9fc4ff', 0.5);
    fill.position.set(300 * k, 160 * k, -260 * k);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.3 * k;
    // Les morceaux sont en millimètres, z vers le haut : le banc les couche dans la scène.
    bench.rotation.x = -Math.PI / 2;
    bench.scale.setScalar(k);
    // La table n'est qu'une ombre : le fond reste uni, sans horizon.
    const table = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.ShadowMaterial({ opacity: 0.4 }));
    table.position.z = -3.2;
    table.receiveShadow = true;
    const metal = new THREE.MeshStandardMaterial({ color: '#9aa3b2', roughness: 0.4, metalness: 0.3, toneMapped: false }), brass = new THREE.MeshStandardMaterial({ color: '#d9a441', roughness: 0.35, metalness: 0.4, toneMapped: false });
    const tip = new THREE.Mesh(new THREE.ConeGeometry(3.4, 7, 16), brass), block = new THREE.Mesh(new THREE.BoxGeometry(17, 13, 9), metal), fan = new THREE.Mesh(new THREE.BoxGeometry(26, 20, 22), new THREE.MeshStandardMaterial({ color: '#2b313d', roughness: 0.7, toneMapped: false }));
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = 3.5; block.position.z = 11.5; fan.position.z = 27;
    for (const m of [tip, block, fan]) m.castShadow = true;
    head.add(tip, block, fan);
    // La poutre sur laquelle elle glisse : on reconnaît une imprimante au premier coup d'œil.
    this.beam.geometry = new THREE.BoxGeometry(1, 9, 9);
    this.beam.material = metal;
    this.beam.castShadow = true;
    head.visible = this.beam.visible = false;
    bench.add(table, head, this.beam);
    scene.add(sun, sun.target, fill, bench);
  }

  /** Redécoupe la maison ; `rise` : elle remonte couche par couche. */
  private slice(rise: boolean) {
    const scale = scalesFor(this.plan, this.bed)[this.rank], key = [scale, this.low, this.furniture && this.shapes.size].join();
    let all = this.made.get(key);
    if (!all) {
      all = printPieces(this.plan, { scale, low: this.low, furniture: this.furniture }, this.shapes, { ground: t('floorGround'), roof: t('printRoof') });
      if (this.made.size > 5) this.made.clear();
      this.made.set(key, all);
    }
    this.pieces = all.filter((p) => !this.off.has(p.id));
    this.lay(all);
    this.tall = Math.max(1, ...this.pieces.map((p) => p.size[2]));
    const run = rise && !this.host.still && this.pieces.length > 0;
    if (run) { this.time = 0; this.grow.value = 0; } else if (this.time >= RISE || this.host.still) this.grow.value = 1e6;
    this.head.visible = this.beam.visible = run || (this.time < RISE && !this.host.still);
    this.shadow = true;
    this.host.render();
  }

  private readonly laid: THREE.Object3D[] = [];
  private readonly spent: { dispose(): void }[] = [];
  private put(o: THREE.Object3D, x: number, y: number, z = 0) { o.position.set(x, y, z); this.bench.add(o); this.laid.push(o); return o; }
  private spend<T extends { dispose(): void }>(x: T): T { this.spent.push(x); return x; }

  /** Pose les plateaux et les morceaux. */
  private lay(all: PrintPiece[]) {
    this.laid.forEach((o) => o.removeFromParent());
    this.spent.forEach((x) => x.dispose());
    this.laid.length = this.spent.length = 0;
    const { bed } = this, { placed, plates, big } = arrange(this.pieces.map((p) => [p.size[0], p.size[1]]), bed), stride = bed * 1.12;
    this.placed = placed;
    const cm = (v: number) => (v / 10).toLocaleString(getLang(), { maximumFractionDigits: 1 });
    const grid = this.spend(drawn(1024, 1024, (c) => {
      const s = 1024 / bed;
      c.fillStyle = '#2b303a'; c.fillRect(0, 0, 1024, 1024);
      for (let v = 0; v <= bed; v += 10) { c.fillStyle = v % 50 ? 'rgba(255,255,255,.055)' : 'rgba(255,255,255,.13)'; c.fillRect(v * s - 0.8, 0, 1.6, 1024); c.fillRect(0, 1024 - v * s - 0.8, 1024, 1.6); }
      c.fillStyle = 'rgba(255,255,255,.42)'; c.font = '600 22px system-ui, sans-serif'; c.textAlign = 'right';
      c.fillText(`${cm(bed)} × ${cm(bed)} cm`, 1008, 1008);
    }));
    const top = this.spend(new THREE.MeshStandardMaterial({ map: grid, roughness: 0.8, metalness: 0, toneMapped: false })), side = this.spend(new THREE.MeshStandardMaterial({ color: '#4a5261', roughness: 0.6, toneMapped: false })), slab = this.spend(new THREE.BoxGeometry(bed, bed, 3));
    for (let i = 0; i < plates; i++) {
      const m = new THREE.Mesh(slab, [side, side, side, side, top, side]);
      m.receiveShadow = m.castShadow = true;
      this.put(m, i * stride + bed / 2, bed / 2, -1.55);
    }
    for (const q of placed) {
      const p = this.pieces[q.piece], g = this.spend(new THREE.BufferGeometry()), [w, d] = q.turned ? [p.size[1], p.size[0]] : p.size, x = q.plate * stride + q.x;
      g.setAttribute('position', new THREE.BufferAttribute(p.tris, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, big.includes(q.piece) ? this.wrong : this.plastic);
      m.castShadow = m.receiveShadow = true;
      if (q.turned) m.rotation.z = Math.PI / 2;
      this.put(m, q.turned ? x + w : x, q.y);
      const tag = this.spend(drawn(768, 96, (c) => {
        c.fillStyle = '#e8edf6'; c.font = '700 46px system-ui, sans-serif'; c.textBaseline = 'middle'; c.fillText(p.name, 4, 50, 380);
        const after = Math.min(380, c.measureText(p.name).width) + 22;
        c.fillStyle = 'rgba(232,237,246,.6)'; c.font = '500 38px system-ui, sans-serif'; c.fillText(`${cm(p.size[0])} × ${cm(p.size[1])} cm`, after, 51);
      }));
      const long = Math.min(w, 62), label = new THREE.Mesh(this.spend(new THREE.PlaneGeometry(long, long / 8)), this.spend(new THREE.MeshBasicMaterial({ map: tag, transparent: true, toneMapped: false, depthWrite: false })));
      this.put(label, x + long / 2, q.y - long / 16 - 0.6, 0.06);
    }
    // Une pièce de 2 € posée devant : on voit tout de suite si c'est grand.
    const face = this.spend(drawn(256, 256, (c) => {
      const disc = (r: number, ink: string) => { c.fillStyle = ink; c.beginPath(); c.arc(128, 128, r, 0, 7); c.fill(); };
      disc(128, '#c9ced6'); disc(94, '#d8b25a');
      c.fillStyle = '#a07a2c'; c.font = '800 128px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('2', 128, 136);
    }));
    const coin = new THREE.Mesh(this.spend(new THREE.CylinderGeometry(12.875, 12.875, 2.2, 48)), [this.spend(new THREE.MeshStandardMaterial({ color: '#b9bfc9', roughness: 0.4, metalness: 0.3, toneMapped: false })), this.spend(new THREE.MeshStandardMaterial({ map: face, roughness: 0.45, metalness: 0.2, toneMapped: false })), side]);
    coin.rotation.x = Math.PI / 2;
    coin.rotation.y = Math.PI / 2;
    coin.castShadow = true;
    this.put(coin, 14, -20, -2);

    const wide = plates * stride - bed * 0.12, k = this.k, box = new THREE.Box3(new THREE.Vector3(0, 0, -bed * k), new THREE.Vector3(wide * k, Math.max(20, ...this.pieces.map((p) => p.size[2])) * k, 26 * k)), c = box.getCenter(new THREE.Vector3());
    this.bench.position.set(-c.x, 0, -c.z);
    box.translate(new THREE.Vector3(-c.x, 0, -c.z));
    const reach = Math.max(wide, bed) * k;
    this.sun.position.set(-reach * 0.55, reach * 1.1, reach * 0.6);
    const cam = this.sun.shadow.camera;
    Object.assign(cam, { left: -reach * 0.75, right: reach * 0.75, top: reach * 0.75, bottom: -reach * 0.75, near: reach * 0.1, far: reach * 3 });
    cam.updateProjectionMatrix();
    this.host.stage(this.scene, box);
    this.tell(all, big.length > 0);
  }

  /** Les chiffres, et les boutons qui vont avec. */
  private tell(all: PrintPiece[], wrong: boolean) {
    const { pieces } = this, scales = scalesFor(this.plan, this.bed), cm = (v: number) => (v / 10).toLocaleString(getLang(), { maximumFractionDigits: v < 100 ? 1 : 0 });
    const long = Math.max(...all.map((p) => Math.max(p.size[0], p.size[1])), 0) * scales[this.rank];
    Array.from(this.sizes.children).forEach((b, i) => { b.classList.toggle('ow-on', i === this.rank); b.setAttribute('aria-pressed', String(i === this.rank)); b.querySelector('small')!.textContent = `${cm(long / scales[i])} cm`; });
    const chip = (id: string, name: string, on: boolean, run: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ow-chip${on ? ' ow-on' : ''}`;
      b.dataset.part = id;
      b.setAttribute('aria-pressed', String(on));
      b.textContent = name;
      b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
      return b;
    };
    const cut = document.createElement('span');
    cut.className = 'ow-print-cut';
    this.parts.replaceChildren(
      ...all.map((p) => chip(p.id, p.name, !this.off.has(p.id), () => { if (!this.off.delete(p.id)) this.off.add(p.id); this.slice(false); })), cut,
      ...(this.shapes.size ? [chip('furniture', t('printFurniture'), this.furniture, () => { this.furniture = !this.furniture; this.slice(true); })] : []),
      chip('low', t('printLow'), this.low, () => { this.low = !this.low; this.slice(true); }),
    );
    const high = pieces.reduce((s, p) => s + p.size[2], 0), g = pieces.reduce((s, p) => s + p.grams, 0), w = Math.max(0, ...pieces.map((p) => p.size[0])), d = Math.max(0, ...pieces.map((p) => p.size[1]));
    const piled = !this.low && pieces.length > 1, facts = t(piled ? 'printFacts' : pieces.length > 1 ? 'printFactsApart' : 'printFactsOne');
    this.facts.textContent = !pieces.length ? t('printNothing') : wrong ? t('printTooBig')
      : `${tn(piled ? 'printStack' : 'printCount', pieces.length)} · ${facts.replace('{s}', `${cm(w)} × ${cm(d)} × ${cm(piled ? high : Math.max(...pieces.map((p) => p.size[2])))}`).replace('{g}', String(Math.max(5, Math.round(g / 5) * 5))).replace('{e}', String(scales[this.rank]))}`;
    this.facts.classList.toggle('ow-print-no', wrong);
    this.go.disabled = this.raw.disabled = !pieces.length;
  }

  private async save(kind: '3mf' | 'stl') {
    const scale = scalesFor(this.plan, this.bed)[this.rank], base = `${fileName(t('printFile'))}-1-${scale}`;
    const file = kind === 'stl' ? stlFiles(this.pieces, base) : { name: `${base}.3mf`, type: 'model/3mf', data: threeMf(this.pieces, this.placed, this.bed, t('printFile')) };
    await saveFile(new File([file.data as BlobPart], file.name, { type: file.type }));
    if (!this.gone) this.facts.textContent = t('printSaved');
  }

  private build(): HTMLElement {
    const { bar, sizes, parts, facts, go, raw } = this, head = document.createElement('div'), foot = document.createElement('div'), end = document.createElement('div'), x = document.createElement('button'), plate = document.createElement('label'), pick = document.createElement('select');
    bar.className = 'ow-surface ow-mode ow-print';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', t('explorePrint'));
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    sizes.className = parts.className = 'ow-layers-row';
    SIZES.forEach((key, i) => {
      const b = document.createElement('button'), s = document.createElement('small');
      b.type = 'button';
      b.className = 'ow-chip';
      b.dataset.size = String(i);
      b.append(t(key), s);
      b.addEventListener('click', (e) => { e.stopPropagation(); if (this.rank === i) return; this.rank = i; this.slice(true); });
      sizes.append(b);
    });
    raw.type = go.type = x.type = 'button';
    raw.className = 'ow-btn ow-ghost';
    raw.textContent = 'STL';
    raw.title = t('printStl');
    go.className = 'ow-btn ow-primary';
    go.append(icon('download', 17), document.createTextNode(t('printDownload')));
    raw.addEventListener('click', (e) => { e.stopPropagation(); void this.save('stl'); });
    go.addEventListener('click', (e) => { e.stopPropagation(); void this.save('3mf'); });
    x.className = 'ow-ib';
    x.setAttribute('aria-label', t('talkClose'));
    x.append(icon('close', 18));
    x.addEventListener('click', (e) => { e.stopPropagation(); this.host.close(); });
    end.className = 'ow-print-end';
    end.append(raw, go, x);
    head.className = 'ow-layers-head';
    head.append(sizes, end);
    pick.className = 'ow-pick';
    for (const b of BEDS) pick.add(new Option(`${b / 10} × ${b / 10} cm`.replace(/\./g, getLang() === 'fr' ? ',' : '.'), String(b)));
    pick.value = String(this.bed);
    pick.addEventListener('change', () => { this.bed = Number(pick.value); localStorage.setItem(BED_KEY, pick.value); this.slice(false); });
    plate.append(t('printBed'), pick);
    foot.className = 'ow-print-foot';
    foot.append(facts, plate);
    facts.className = 'ow-moods-note';
    facts.setAttribute('role', 'status');
    bar.append(head, parts, foot);
    return bar;
  }

  /** Rend `true` s'il faut redessiner. */
  step(dt: number): boolean {
    if (this.host.still || this.time >= RISE || !this.pieces.length) return false;
    this.time = Math.min(RISE, this.time + dt);
    const u = this.time / RISE, z = this.tall * (u < 1 ? u * (0.35 + 0.65 * u) : 1);
    this.grow.value = u < 1 ? z : 1e6;
    this.head.visible = this.beam.visible = u < 1;
    // La tête passe d'un morceau à l'autre en balayant chacun.
    const n = this.placed.length, at = this.time * 2.6, q = this.placed[Math.floor(at) % n], p = this.pieces[q.piece], [w, d] = q.turned ? [p.size[1], p.size[0]] : p.size, s = at % 1;
    this.head.position.set(q.plate * this.bed * 1.12 + q.x + w * (0.5 + 0.46 * Math.sin(s * 34)), q.y + d * (0.05 + 0.9 * s), z);
    this.beam.scale.x = this.bed + 34;
    this.beam.position.set(q.plate * this.bed * 1.12 + this.bed / 2, this.head.position.y + 16, z + 30);
    this.shadow = true;
    return true;
  }

  dispose() {
    this.gone = true;
    this.size?.disconnect();
    window.removeEventListener('keydown', this.key, true);
    this.bar.remove();
    this.host.raise(0);
    this.host.stage(null, null);
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.geometry.dispose(); for (const x of [m.material].flat()) { (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); } });
    this.spent.forEach((x) => x.dispose());
    this.plastic.dispose();
    this.wrong.dispose();
    this.sun.shadow.dispose();
  }
}
