/**
 * ai/brand.ts — le logo d'une IA, celui que Home Assistant montre lui-même.
 *
 * Il vient de son service d'images : rien à embarquer, et il suit la marque si
 * elle change. Sans internet, le bouton garde simplement son nom.
 */
const DOMAIN: Record<string, string> = {
  'Google Gemini': 'google_generative_ai_conversation', Gemini: 'google_generative_ai_conversation',
  Claude: 'anthropic', 'Claude Code': 'anthropic',
  ChatGPT: 'openai_conversation', Codex: 'openai_conversation',
  Ollama: 'ollama',
};

export const brandUrl = (name: string): string | null => (DOMAIN[name] ? `https://brands.home-assistant.io/${DOMAIN[name]}/dark_icon.png` : null);

/** Rien à lire : le nom est écrit à côté. */
export function brand(name: string, size = 18): HTMLElement | null {
  const src = brandUrl(name);
  if (!src) return null;
  const img = document.createElement('img');
  img.width = img.height = size;
  img.alt = '';
  img.style.cssText = `width:${size}px;height:${size}px;object-fit:contain;flex:none;`;
  // L'adresse de la maison ne part pas avec la demande.
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => img.remove());
  img.src = src;
  return img;
}
