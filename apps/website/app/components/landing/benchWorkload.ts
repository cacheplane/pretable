import {
  createScenarioDataset,
  type ScenarioRow,
} from "@pretable-internal/scenario-data";
import type { PretableColumn } from "@pretable/react";

/**
 * A support queue with the size and shape of the S2 benchmark table: the same
 * row count, column widths, wrapping, pinning and scores. The benchmark's own
 * text is filler with a token number in it, which reads as a fault on a page, so
 * the words here are different. Nothing is measured on this table.
 */

/** What a customer wrote, and the reply in the same language. */
const CONVERSATIONS: readonly (readonly [message: string, reply: string])[] = [
  [
    "Hola, mi pedido llegó con una caja abierta. Faltan dos tazas y necesito el juego completo antes del viernes.",
    "Lo sentimos mucho. Hoy mismo enviamos las dos tazas y llegarán el jueves.",
  ],
  [
    "Can I change the delivery address?",
    "Yes. The parcel has not left yet, so I have updated the address for you.",
  ],
  [
    "Bonjour, la facture indique deux fois les frais de livraison. Pouvez-vous la corriger ?",
    "C’est corrigé. Vous recevrez la nouvelle facture par courriel.",
  ],
  [
    "注文した棚の色が写真と違います。白を注文しましたが、届いたのは灰色でした。交換できますか。",
    "ご迷惑をおかけしました。白い棚をすぐにお送りします。",
  ],
  [
    "The app signs me out every time I open the order page on my phone. It works on my laptop.",
    "Thank you for the details. A fix is in the next release, and the website works on your phone until then.",
  ],
  [
    "مرحبا، لم يصل طلبي بعد. هل يمكنكم التحقق من موعد التسليم؟",
    "مرحبا، طلبك في الطريق وسيصل غدا.",
  ],
  [
    "Olá, comprei a mesa errada. Ainda está na embalagem e gostaria de trocar pela versão maior.",
    "Sem problema. Enviamos uma etiqueta de devolução e reservamos a mesa maior.",
  ],
];

const NOTES = [
  "Replacement approved. Check the packing step for this item.",
  "Address changed before pickup.",
  "Same fault on three other invoices this week, so I sent them to billing together.",
  "Wrong color picked. The two shelf codes differ by one digit.",
  "Matches a known sign-out bug on small screens. Linked to the open issue.",
  "The carrier shows it at the local depot.",
];

const FOLLOW_UPS = [
  "Ask if it arrived",
  "Send the receipt",
  "Confirm the refund",
  "Close if no reply",
  "Check the address",
];

const OWNERS = ["Maya", "Jonas", "Priya", "Triage agent", "Billing agent"];
const STATUSES = ["Open", "Waiting", "Replied", "Done"];

const pick = <T>(list: readonly T[], index: number): T =>
  list[index % list.length]!;

function header(index: number): string {
  if (index < 3) return ["Customer message", "Reply", "Agent note"][index]!;
  const step = Math.floor(index / 4);
  if (index === 3) return "Score";
  return `${pick(["Follow-up", "Owner", "Status", "Score"], index)} ${step}`;
}

function words(row: number, index: number): string | undefined {
  // The message, its reply and its note stay together, in a mixed order.
  if (index === 0) return pick(CONVERSATIONS, row)[0];
  if (index === 1) return pick(CONVERSATIONS, row)[1];
  if (index === 2) return pick(NOTES, row % CONVERSATIONS.length);
  if (index % 4 === 0) return pick(FOLLOW_UPS, row * 3 + index);
  if (index % 4 === 1) return pick(OWNERS, row * 2 + index);
  if (index % 4 === 2) return pick(STATUSES, row + index);
  return undefined;
}

export function createWorkload({
  maxPinnedPx = Infinity,
}: { maxPinnedPx?: number } = {}): {
  columns: PretableColumn<ScenarioRow>[];
  rows: readonly ScenarioRow[];
} {
  const dataset = createScenarioDataset("S2", { scale: "hypothesis" });
  return {
    columns: dataset.columns.map(({ id, wrap, widthPx, pinned }, index) => ({
      id,
      header: header(index),
      wrap,
      widthPx: pinned && widthPx ? Math.min(widthPx, maxPinnedPx) : widthPx,
      pinned,
      value: (row) => row[id],
    })),
    rows: dataset.rows.map((source, rowIndex) => {
      const row = { ...source };
      dataset.columns.forEach(({ id }, index) => {
        const text = words(rowIndex, index);
        if (text !== undefined) row[id] = text;
      });
      return row;
    }),
  };
}
