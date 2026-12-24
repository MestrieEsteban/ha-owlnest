/**
 * talk/listen.ts — écouter ce qu'on dit à la maison.
 *
 * D'abord avec l'oreille de Home Assistant, qui peut rester à la maison ; à
 * défaut avec celle du navigateur. Le micro exige une page sécurisée (https) :
 * sans elle, pas de bouton micro, on écrit.
 */
import type { Hass } from '../types';
import { preferred, run } from './assist';

export interface Listening { /** On a fini de parler. */ stop: () => void; /** On n'a rien dit. */ cancel: () => void }
export interface Ear { start: (on: EarEvents) => Promise<Listening> }
export interface EarEvents { /** 0 à 1 : le volume de la voix. */ level: (v: number) => void; partial: (text: string) => void; done: (text: string) => void; error: (kind: 'denied' | 'nothing' | 'failed') => void }

interface Recognition { lang: string; interimResults: boolean; maxAlternatives: number; start(): void; stop(): void; abort(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null }
interface Socketed { socket?: WebSocket }

const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && (typeof AudioContext !== 'undefined');
const browserEar = (): (new () => Recognition) | null => {
  const g = globalThis as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return g.SpeechRecognition ?? g.webkitSpeechRecognition ?? null;
};

export async function earOf(hass: Hass, language: string): Promise<Ear | null> {
  const pipe = await preferred(hass);
  if (pipe?.stt_engine && canRecord() && (hass.connection as Socketed | undefined)?.socket) return { start: (on) => throughHome(hass, pipe.id, on) };
  const Heard = browserEar();
  if (Heard && globalThis.isSecureContext) return { start: (on) => throughBrowser(new Heard(), language, on) };
  return null;
}

/** 16 bits, un canal : ce que Home Assistant attend. */
export function toPcm(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) { const v = Math.max(-1, Math.min(1, input[i])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
  return out;
}

async function throughHome(hass: Hass, pipeline: string, on: EarEvents): Promise<Listening> {
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { on.error('denied'); return { stop: () => {}, cancel: () => {} }; }
  const audio = new AudioContext(), mic = audio.createMediaStreamSource(stream), tap = audio.createScriptProcessor(4096, 1, 1), quiet = audio.createGain();
  quiet.gain.value = 0;
  const socket = (hass.connection as Socketed).socket!;
  let handler: number | null = null, waiting: Int16Array[] | null = [], over = false, spoken = false;
  const send = (pcm: Int16Array) => {
    if (handler === null) return;
    // Le premier octet dit à Home Assistant à quelle écoute appartient ce son.
    const data = new Uint8Array(1 + pcm.byteLength);
    data[0] = handler;
    data.set(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), 1);
    if (socket.readyState === 1) socket.send(data);
  };
  tap.onaudioprocess = (e) => {
    if (over) return;
    const input = e.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < input.length; i += 8) sum += input[i] * input[i];
    on.level(Math.min(1, Math.sqrt((sum * 8) / input.length) * 5));
    const pcm = toPcm(input);
    if (waiting) waiting.push(pcm); else send(pcm);
  };
  const close = () => {
    if (over) return;
    over = true;
    tap.onaudioprocess = null;
    tap.disconnect(); mic.disconnect(); quiet.disconnect();
    stream.getTracks().forEach((x) => x.stop());
    void audio.close();
    on.level(0);
  };
  mic.connect(tap); tap.connect(quiet); quiet.connect(audio.destination);
  void audio.resume();
  run(hass, { start_stage: 'stt', end_stage: 'stt', input: { sample_rate: audio.sampleRate }, pipeline }, (e) => {
    if (e.type === 'run-start') handler = Number((e.data?.runner_data as { stt_binary_handler_id?: number } | undefined)?.stt_binary_handler_id ?? NaN);
    if (e.type === 'run-start' && Number.isNaN(handler)) handler = null;
    if (e.type === 'stt-start' && waiting) { const kept = waiting; waiting = null; kept.forEach(send); }
    if (e.type === 'stt-vad-end') close();
    if (e.type === 'stt-end') { spoken = true; close(); const text = String((e.data?.stt_output as { text?: string } | undefined)?.text ?? '').trim(); if (text) on.done(text); else on.error('nothing'); }
  }).then(() => { close(); if (!spoken) on.error('nothing'); }, (e: Error) => { close(); if (!spoken) on.error(/no-text|timeout|recogni/i.test(e.message) ? 'nothing' : 'failed'); });
  return {
    // Un envoi vide : « j'ai fini de parler ».
    stop: () => { if (!over) { send(new Int16Array(0)); close(); } },
    cancel: () => { spoken = true; send(new Int16Array(0)); close(); },
  };
}

function throughBrowser(rec: Recognition, language: string, on: EarEvents): Promise<Listening> {
  let said = '', ended = false;
  rec.lang = language;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => { said = Array.from(e.results).map((r) => r[0].transcript).join('').trim(); on.partial(said); on.level(0.35 + Math.random() * 0.4); };
  rec.onerror = (e) => { if (ended) return; ended = true; on.level(0); on.error(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : e.error === 'no-speech' || e.error === 'aborted' ? 'nothing' : 'failed'); };
  rec.onend = () => { if (ended) return; ended = true; on.level(0); if (said) on.done(said); else on.error('nothing'); };
  rec.start();
  return Promise.resolve({ stop: () => rec.stop(), cancel: () => { ended = true; on.level(0); rec.abort(); } });
}
