/** Codes are typed from a chat, so spaces, dashes and case don't matter. */
export function normalizeTesterCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}
