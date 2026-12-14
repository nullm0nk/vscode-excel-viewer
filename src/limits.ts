export const MAX_FILE = 12 * 1024 * 1024;
export class PreviewError extends Error {}
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new PreviewError(message);
}
export function dimensions(rows: number, cols: number) {
  check(
    rows <= 100000 && cols <= 1024,
    "This preview supports up to 100,000 rows and 1,024 columns per sheet.",
  );
}
