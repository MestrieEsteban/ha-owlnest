/**
 * ai/drafts.ts — les maisons que propose un assistant relié à Home Assistant.
 *
 * Claude, ChatGPT ou un agent de Home Assistant dessine avec les outils de
 * l'intégration (custom_components/owlnest/llm_api.py). Sa maison arrive ici
 * en direct, comme une proposition : la carte dit ce qu'elle en a compris,
 * l'assistant peut se corriger, et la personne garde ou non. Rien n'est écrit
 * avant son accord.
 */

import { readBrief, BriefError } from '../plan/brief-read';
import { planFromBrief } from '../plan/brief';
import { lightsInRooms, type AskedLight } from '../plan/known-home';
import { floorViews, hasWalls } from '../plan/floors';
import { faces } from '../plan/graph';
import { roomTypeOf } from '../plan/rooms';
import { pointInPolygon } from '../plan/geometry';
import type { PlanDoc } from '../plan/types';

export interface Proposal {
  id: string;
  kind: 'home' | 'lights';
  /** Le nom que l'assistant se donne : « Claude ». */
  from?: string;
  /** La maison concernée ; absente, celle de la carte qu'on regarde. */
  scene_id?: string;
  home?: Record<string, unknown>;
  /** La maison actuelle, modifiée : ses meubles et ses couleurs restent. */
  change?: boolean;
  lights?: AskedLight[];
}

export interface FeedHass {
  user?: { is_admin?: boolean };
  callWS: <T>(msg: Record<string, unknown>) => Promise<T>;
  connection?: {
    subscribeMessage?: <T>(heard: (event: T) => void, msg: Record<string, unknown>) => Promise<() => unknown>;
  };
}

/** Une intégration plus ancienne que la carte ne connaît pas la commande : inutile d'insister. */
const RETRY = 5 * 60_000;

export class DraftFeed {
  /** L'intégration répond : un assistant relié pourra dessiner ici. */
  ready = false;
  private hass: FeedHass | null = null;
  private link: FeedHass['connection'] | null = null;
  private stop: (() => unknown) | null = null;
  private retryAt = 0;

  constructor(private heard: (p: Proposal | null) => void) {}

  /** À chaque état reçu de Home Assistant : s'abonne une seule fois par connexion. */
  attach(hass: FeedHass, now = Date.now()) {
    this.hass = hass;
    const link = hass.connection;
    if (!link?.subscribeMessage || !hass.user?.is_admin || this.link === link || now < this.retryAt) return;
    this.close();
    this.link = link;
    link.subscribeMessage<{ draft?: Proposal | null }>((e) => { if (this.link === link) this.heard(e.draft ?? null); }, { type: 'owlnest/subscribe' })
      .then((stop) => {
        if (this.link !== link) { void stop(); return; }
        this.stop = stop;
        this.ready = true;
      })
      .catch(() => { if (this.link === link) { this.link = null; this.retryAt = now + RETRY; } });
  }

  /** Dit à l'assistant ce que la carte a fait de sa proposition. */
  report(id: string, report: Record<string, unknown>) {
    void this.hass?.callWS({ type: 'owlnest/draft_report', draft_id: id, report }).catch(() => { /* il saura que ça attend */ });
  }

  /** Gardée ou non : les autres écrans l'oublient. */
  done(id: string, kept: boolean) {
    void this.hass?.callWS({ type: 'owlnest/draft_done', draft_id: id, kept }).catch(() => { /* elle sera reproposée */ });
  }

  close() {
    const stop = this.stop;
    this.link = null;
    this.stop = null;
    this.ready = false;
    if (stop) try { void Promise.resolve(stop()).catch(() => {}); } catch { /* déjà fermée */ }
  }
}

/** Les pièces posées à l'écart de la maison : souvent une erreur de position. */
function apart(doc: PlanDoc): string[] {
  const group = new Map<string, string>();
  const root = (id: string): string => { const up = group.get(id); return !up || up === id ? id : root(up); };
  for (const w of doc.walls) group.set(root(w.a), root(w.b));
  const all = faces(doc), homes = new Map<string, { names: string[]; area: number }>();
  for (const r of doc.rooms) {
    const f = all.filter((g) => pointInPolygon(r.seed, g.poly)).sort((a, b) => a.area - b.area)[0];
    if (!f) continue;
    const home = homes.get(root(f.nodes[0])) ?? { names: [], area: 0 };
    // Une terrasse ou un garage au fond du jardin, ça existe.
    if (!['terrace', 'garage'].includes(roomTypeOf(r.name) ?? '')) home.names.push(r.name);
    home.area += f.area;
    homes.set(root(f.nodes[0]), home);
  }
  return [...homes.values()].sort((a, b) => b.area - a.area).slice(1).flatMap((h) => h.names);
}

/** Ce qu'on tire d'une proposition, sans rien montrer : la réponse que l'assistant attend. */
export function weigh(p: Proposal, current: PlanDoc | null | undefined): Record<string, unknown> {
  const home = current && hasWalls(current) ? current : undefined;
  try {
    if (p.kind === 'lights') {
      if (!home) return { error: 'no home is drawn on this card yet' };
      const lit = lightsInRooms(home, p.lights ?? []);
      return { placed: lit.placed, ...(lit.left.length ? { not_placed: lit.left.map((l) => l.entity) } : {}) };
    }
    const { plan, report } = planFromBrief(readBrief(p.home ?? {}), p.change && home ? { base: home } : {});
    const sizes = floorViews(plan).flatMap((v) => {
      const all = faces(v.doc);
      return v.doc.rooms.flatMap((r) => {
        const f = all.filter((g) => pointInPolygon(r.seed, g.poly)).sort((a, b) => a.area - b.area)[0];
        return f ? [`${r.name} ${Math.round(f.area * 10) / 10}`] : [];
      });
    });
    const alone = floorViews(plan).flatMap((v) => apart(v.doc));
    return {
      living_area_m2: report.area, floors: report.floors, doors: report.doors, windows: report.windows, scale: report.scale,
      // De quoi comparer avec les surfaces écrites sur le plan.
      rooms_m2: sizes,
      ...(alone.length ? { apart: alone } : {}),
      ...(report.dropped ? { dropped: report.dropped } : {}),
      ...(report.added ? { openings_added: report.added } : {}),
    };
  } catch (err) {
    return { error: err instanceof BriefError ? 'no room could be read: give each room a "box" [left, top, right, bottom] or "points"' : String(err instanceof Error ? err.message : err) };
  }
}

// ── Relier un assistant ────────────────────────────────────────────────────

/** Une machine qu'on ne joint que depuis la maison. */
const isLocal = (host: string) => !host.includes('.') || host.startsWith('[')
  || /\.(local|lan|home|internal|localdomain|arpa|test)$/.test(host)
  || /^(10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host);

/** La première adresse que les serveurs de Claude ou de ChatGPT peuvent joindre. */
export function publicAddress(urls: readonly unknown[]): string | null {
  for (const u of urls) {
    if (typeof u !== 'string' || !u) continue;
    try {
      const { protocol, hostname, origin } = new URL(u);
      if (protocol === 'https:' && !isLocal(hostname)) return origin;
    } catch { /* pas une adresse */ }
  }
  return null;
}

interface LinkHass extends FeedHass {
  config?: { components?: string[]; external_url?: string | null };
  callApi?: <T>(method: 'GET' | 'POST' | 'DELETE', path: string, data?: unknown) => Promise<T>;
}

/** Où un assistant peut joindre ce Home Assistant : son adresse déclarée, celle de la page, ou Home Assistant Cloud. */
export async function assistantAddress(hass: LinkHass, page: string): Promise<string | null> {
  const known = publicAddress([hass.config?.external_url, page]);
  if (known || !hass.config?.components?.includes('cloud')) return known;
  try {
    const cloud = await hass.callWS<{ remote_domain?: string | null; prefs?: { remote_enabled?: boolean } }>({ type: 'cloud/status' });
    return cloud.remote_domain && cloud.prefs?.remote_enabled !== false ? publicAddress([`https://${cloud.remote_domain}`]) : null;
  } catch { return null; }
}

/** Où en est la liaison avec un assistant. */
export interface AssistantLink {
  /** Home Assistant donne-t-il les outils d'Owlnest aux assistants ? */
  door: () => Promise<Door>;
  /** Les ajouter à ceux que son serveur MCP partage déjà ; faux s'il n'a pas voulu. */
  share: () => Promise<boolean>;
  /** Son adresse vue d'internet, si elle en a une. */
  address: () => Promise<string | null>;
  /** Son adresse dans la maison, pour un outil installé sur un ordinateur. */
  local: string;
}

/** Pas de serveur MCP ; un serveur sans Owlnest, que la carte sait y ajouter (`closed`) ou non (`sealed`) ; tout est prêt. */
export type Door = 'none' | 'closed' | 'sealed' | 'open';

interface Server { entry_id: string; title?: string; modified_at?: number; supports_options?: boolean; disabled_by?: string | null }
interface ServerForm { flow_id: string; type?: string; data_schema?: { name: string; default?: unknown }[] }

const FORM = 'config/config_entries/options/flow';
/** Le nom de nos outils pour Home Assistant : `API_ID` dans llm_api.py. */
const OURS = 'owlnest';

const settingsOf = (form: ServerForm): Record<string, unknown> => Object.fromEntries((form.data_schema ?? []).map((f) => [f.name, f.default]));
/** Un formulaire qu'on ne sait pas lire ne bloque personne : seul un « non » certain compte. */
const shares = (now: Record<string, unknown>) => now.all_llm_apis === true || !Array.isArray(now.llm_hass_api) || now.llm_hass_api.includes(OURS);

/**
 * Le serveur MCP de Home Assistant donne-t-il les outils d'Owlnest aux assistants ?
 *
 * Un serveur ajouté avant Owlnest ne partage que ce qui était coché ce jour-là : l'assistant se relie, puis ne trouve
 * aucune maison. Seul son formulaire de réglages le dit. On l'ouvre comme l'écran de Home Assistant, on le lit, on le
 * referme. Avant Home Assistant 2026.10 il n'existe pas : le titre de l'entrée porte alors la liste de ce qu'elle partage.
 */
export class AssistantDoor {
  private read = '';
  private door: Door = 'none';

  async state(hass: LinkHass): Promise<Door> {
    let server: Server | undefined;
    try { server = await this.server(hass); } catch { return hass.config?.components?.includes('mcp_server') ? 'open' : 'none'; }
    if (!server) return 'none';
    // Le guide regarde souvent : on ne rouvre le formulaire que si l'entrée a changé.
    const now = `${server.entry_id} ${server.modified_at}`;
    if (now !== this.read) {
      this.door = await this.look(hass, server);
      this.read = now;
    }
    return this.door;
  }

  /** Coche Owlnest. Tous les autres réglages repartent tels qu'ils étaient. */
  async share(hass: LinkHass): Promise<boolean> {
    try {
      const server = await this.server(hass);
      const form = await hass.callApi!<ServerForm>('POST', FORM, { handler: server!.entry_id });
      const now = settingsOf(form);
      if (!shares(now)) {
        const saved = await hass.callApi!<ServerForm>('POST', `${FORM}/${form.flow_id}`, { ...now, llm_hass_api: [...now.llm_hass_api as string[], OURS] });
        if (saved.type !== 'create_entry') { await this.leave(hass, form); throw new Error('refused'); }
      } else await this.leave(hass, form);
      this.read = '';
      return true;
    } catch (err) {
      console.warn('[Owlnest] MCP server', err);
      this.door = 'sealed';
      return false;
    }
  }

  private async server(hass: LinkHass): Promise<Server | undefined> {
    return (await hass.callWS<Server[]>({ type: 'config_entries/get', domain: 'mcp_server' })).find((e) => !e.disabled_by);
  }

  private async look(hass: LinkHass, server: Server): Promise<Door> {
    if (!server.supports_options || !hass.callApi) return (server.title ?? '').toLowerCase().includes(OURS) ? 'open' : 'sealed';
    try {
      const form = await hass.callApi<ServerForm>('POST', FORM, { handler: server.entry_id });
      await this.leave(hass, form);
      return shares(settingsOf(form)) ? 'open' : 'closed';
    } catch { return 'open'; }
  }

  /** Refermer sans rien enregistrer ; un formulaire oublié s'effacerait seul au redémarrage. */
  private async leave(hass: LinkHass, form: ServerForm) {
    try { await hass.callApi!('DELETE', `${FORM}/${form.flow_id}`); } catch { /* déjà refermé */ }
  }
}
