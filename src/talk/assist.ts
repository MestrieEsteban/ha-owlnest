/**
 * talk/assist.ts — l'assistant de Home Assistant, celui que la personne a
 * choisi : phrases toutes faites, Claude, Gemini, un modèle à la maison… La
 * carte lui passe ce qu'elle n'a pas compris seule, et sa voix quand il en a une.
 */
import type { Hass } from '../types';

export interface Pipeline { id: string; name: string; language: string; conversation_engine: string; stt_engine: string | null; tts_engine: string | null }
export interface Heard { text: string; conversation: string | null; failed: boolean; /** Les appareils dont il parle. */ entities: string[]; voice: string | null }

interface Said { speech?: { plain?: { speech?: string } }; response_type?: string; data?: { success?: { type?: string; id?: string }[]; targets?: { type?: string; id?: string }[]; code?: string } }
interface Output { response?: Said; conversation_id?: string | null }
export interface PipeEvent { type: string; data?: Record<string, unknown> | null }

/** Un assistant écrit parfois en Markdown : à l'oral comme dans une bulle, on n'en veut pas. */
export const clean = (s: string) => s.replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^\s*[-*•]\s+/gm, '').replace(/^#+\s*/gm, '').replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1').replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').replace(/[ \t]+/g, ' ').replace(/ ?\n+ ?/g, '\n').trim();

const idsOf = (r: Said | undefined) => [...(r?.data?.success ?? []), ...(r?.data?.targets ?? [])].filter((x) => x.type === 'entity' && x.id).map((x) => x.id!);

let known: Promise<Pipeline | null> | null = null;
/** L'assistant préféré, avec son oreille et sa voix. `null` : seulement les phrases de base. */
export function preferred(hass: Hass): Promise<Pipeline | null> {
  known ??= !hass.config?.components || hass.config.components.includes('assist_pipeline')
    ? hass.callWS<{ pipelines: Pipeline[]; preferred_pipeline: string | null }>({ type: 'assist_pipeline/pipeline/list' }).then((r) => r.pipelines.find((p) => p.id === r.preferred_pipeline) ?? r.pipelines[0] ?? null).catch(() => null)
    : Promise.resolve(null);
  return known;
}
export const forget = () => { known = null; };

/** Lance l'assistant et écoute ce qu'il renvoie, jusqu'au bout ou jusqu'à l'erreur. */
export function run(hass: Hass, msg: Record<string, unknown>, heard: (e: PipeEvent) => void, patience = 60_000): Promise<void> {
  const join = hass.connection?.subscribeMessage?.bind(hass.connection);
  if (!join) return Promise.reject(new Error('no connection'));
  return new Promise((done, fail) => {
    let stop: (() => unknown) | null = null, over = false;
    const end = (error?: Error) => { if (over) return; over = true; clearTimeout(timer); void stop?.(); if (error) fail(error); else done(); };
    const timer = setTimeout(() => end(new Error('timeout')), patience);
    join<PipeEvent>((e) => {
      if (over) return;
      heard(e);
      if (e.type === 'run-end') end();
      if (e.type === 'error') end(new Error(String(e.data?.message ?? e.data?.code ?? 'error')));
    }, { type: 'assist_pipeline/run', ...msg }).then((s) => { stop = s; if (over) void s(); }, (e: unknown) => end(e instanceof Error ? e : new Error(String((e as { message?: string })?.message ?? e))));
  });
}

/** Demande à l'assistant. `words` reçoit la réponse au fur et à mesure, quand il sait le faire. */
export async function askAssist(hass: Hass, text: string, language: string, conversation: string | null, aloud: boolean, words: (soFar: string) => void): Promise<Heard> {
  const pipe = await preferred(hass);
  let out: Output | null = null, voice: string | null = null, flow = '';
  if (pipe && hass.connection?.subscribeMessage) {
    await run(hass, { start_stage: 'intent', end_stage: aloud && pipe.tts_engine ? 'tts' : 'intent', input: { text }, pipeline: pipe.id, conversation_id: conversation }, (e) => {
      if (e.type === 'intent-progress') {
        const delta = e.data?.chat_log_delta as { role?: string; content?: string } | undefined;
        if (delta?.role === 'assistant') flow = '';
        if (delta?.content) { flow += delta.content; words(clean(flow)); }
      }
      if (e.type === 'intent-end') out = (e.data?.intent_output as Output | undefined) ?? null;
      if (e.type === 'tts-end') voice = String((e.data?.tts_output as { url?: string } | undefined)?.url ?? '') || null;
    });
  } else out = await hass.callWS<Output>({ type: 'conversation/process', text, language, conversation_id: conversation });
  const said = (out as Output | null)?.response;
  return { text: clean(said?.speech?.plain?.speech ?? flow), conversation: (out as Output | null)?.conversation_id ?? null, failed: !said || said.response_type === 'error', entities: idsOf(said), voice };
}

let playing: HTMLAudioElement | null = null;
export function hush() {
  playing?.pause();
  playing = null;
  try { speechSynthesis.cancel(); } catch { /* pas de voix ici */ }
}

/** Dit la réponse à voix haute : la voix de l'assistant s'il en a une, sinon celle du navigateur. */
export async function speak(hass: Hass, text: string, language: string, url: string | null) {
  hush();
  let from = url;
  if (!from) {
    const pipe = await preferred(hass);
    if (pipe?.tts_engine) await run(hass, { start_stage: 'tts', end_stage: 'tts', input: { text }, pipeline: pipe.id }, (e) => { if (e.type === 'tts-end') from = String((e.data?.tts_output as { url?: string } | undefined)?.url ?? '') || null; }, 12_000).catch(() => {});
  }
  if (from) {
    playing = new Audio(from);
    const ok = await playing.play().then(() => true, () => false);
    if (ok) return;
  }
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = language;
  speechSynthesis.speak(u);
}
