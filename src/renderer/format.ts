export function formatAmount(value: number): string {
  return value.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[\s\u00A0\u202F]/g, '').replace(',', '.');
  if (cleaned.length === 0) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Russian plural forms: [«запись», «записи», «записей»]. */
export function pluralRu(count: number, forms: [string, string, string]): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && mod100 >= 11 && mod100 <= 14) return forms[2];
  if (mod10 >= 2 && mod10 <= 4) return forms[1];
  return forms[2];
}
