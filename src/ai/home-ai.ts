/**
 * ai/home-ai.ts — l'IA que la personne a reliée à Home Assistant.
 *
 * Owlnest ne demande jamais de clé : Home Assistant sait déjà parler à Google,
 * Claude, ChatGPT ou à une IA qui tourne à la maison (Ollama), avec la clé
 * qu'on lui a donnée à lui. On passe par ses commandes officielles : la photo
 * est déposée le temps de la lecture, puis effacée.
 */

export interface AiHass {
  states: Record<string, { state: string; attributes: Record<string, unknown> } | undefined>;
  callWS: <T>(msg: Record<string, unknown>) => Promise<T>;
  fetchWithAuth?: (path: string, init?: RequestInit) => Promise<Response>;
  user?: { is_admin?: boolean };
}

export interface HomeAi { id: string; name: string; /** Sait regarder une image. */ sees: boolean }

/** Drapeaux de `AITaskEntityFeature` dans Home Assistant. */
const ANSWERS = 1, SEES = 2;

/** Les IA prêtes à répondre, celles qui voient d'abord. */
export function homeAis(hass: AiHass | null | undefined): HomeAi[] {
  return Object.entries(hass?.states ?? {})
    .filter(([id, s]) => id.startsWith('ai_task.') && s && s.state !== 'unavailable')
    .map(([id, s]) => {
      const flags = Number(s!.attributes.supported_features ?? 0);
      return { id, name: String(s!.attributes.friendly_name ?? id.slice(8)), sees: !!(flags & SEES), answers: !!(flags & ANSWERS) };
    })
    .filter((a) => a.answers)
    .sort((a, b) => Number(b.sees) - Number(a.sees) || a.name.localeCompare(b.name))
    .map(({ id, name, sees }) => ({ id, name, sees }));
}

/** Ce qui a empêché la réponse, pour le dire simplement. */
export class AiError extends Error {
  constructor(readonly reason: 'upload' | 'refused' | 'empty', message = '') {
    super(message || reason);
  }
}

const text = (v: unknown): string => {
  if (typeof v === 'string') return v;
  return v && typeof v === 'object' ? JSON.stringify(v) : '';
};

/** Pose une question à l'IA, avec une photo s'il y en a une. Rend sa réponse en texte. */
export async function askHomeAi(hass: AiHass, ai: HomeAi, instructions: string, photo?: Blob, task = 'Owlnest floor plan'): Promise<string> {
  let image: string | undefined;
  if (photo) {
    if (!hass.fetchWithAuth) throw new AiError('upload');
    const form = new FormData();
    form.append('file', new File([photo], 'owlnest-plan.jpg', { type: photo.type || 'image/jpeg' }));
    const res = await hass.fetchWithAuth('/api/image/upload', { method: 'POST', body: form });
    if (!res.ok) throw new AiError('upload', `HTTP ${res.status}`);
    image = ((await res.json()) as { id?: string }).id;
    if (!image) throw new AiError('upload');
  }
  try {
    const res = await hass.callWS<{ response?: { data?: unknown } }>({
      type: 'call_service', domain: 'ai_task', service: 'generate_data', return_response: true,
      service_data: {
        task_name: task, entity_id: ai.id, instructions,
        ...(image ? { attachments: [{ media_content_id: `media-source://image_upload/${image}`, media_content_type: photo!.type || 'image/jpeg' }] } : {}),
      },
    });
    const answer = text(res?.response?.data).trim();
    if (!answer) throw new AiError('empty');
    return answer;
  } catch (err) {
    if (err instanceof AiError) throw err;
    throw new AiError('refused', String((err as { message?: string })?.message ?? err));
  } finally {
    // La photo n'avait besoin d'être là que le temps de la lecture.
    if (image) void hass.callWS({ type: 'image/delete', image_id: image }).catch(() => {});
  }
}
