/**
 * shades/orders.ts — les volets qui ne disent jamais où ils en sont.
 *
 * L'intégration retient le dernier ordre qu'ils ont reçu, d'où qu'il vienne
 * (custom_components/owlnest/orders.py), et le dit aux cartes ouvertes.
 */

export interface OrderHass {
  connection?: { subscribeMessage?: <T>(heard: (event: T) => void, msg: Record<string, unknown>) => Promise<() => unknown> };
}

/** Une intégration plus ancienne que la carte ne connaît pas la commande : inutile d'insister. */
const RETRY = 5 * 60_000;

export class OrderFeed {
  /** 0 ouvert, 1 fermé, par volet. */
  orders: Readonly<Record<string, number>> = {};
  private link: OrderHass['connection'] | null = null;
  private stop: (() => unknown) | null = null;
  private retryAt = 0;

  constructor(private heard: () => void) {}

  /** S'abonne une seule fois par connexion ; à n'appeler que si un volet de la maison est muet. */
  attach(hass: OrderHass, now = Date.now()) {
    const link = hass.connection;
    if (!link?.subscribeMessage || this.link === link || now < this.retryAt) return;
    this.close();
    this.link = link;
    link.subscribeMessage<{ orders?: Record<string, number> }>((e) => { if (this.link === link) { this.orders = e.orders ?? {}; this.heard(); } }, { type: 'owlnest/orders' })
      .then((stop) => { if (this.link === link) this.stop = stop; else void stop(); })
      .catch(() => { if (this.link === link) { this.link = null; this.retryAt = now + RETRY; } });
  }

  close() {
    const stop = this.stop;
    this.link = null;
    this.stop = null;
    if (stop) try { void Promise.resolve(stop()).catch(() => {}); } catch { /* déjà fermée */ }
  }
}
