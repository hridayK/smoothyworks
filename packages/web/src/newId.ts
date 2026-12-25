// canvas.PHONE.1
/**
 * A random ID. crypto.randomUUID does not exist when a phone opens the app
 * over HTTP, but this does.
 */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}
