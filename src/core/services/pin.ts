/**
 * A convenience lock for shared computers. It is not security: data is stored
 * unencrypted, and the interface says so wherever the PIN appears.
 */
const hex = (b: ArrayBuffer | Uint8Array) => Array.from(b instanceof Uint8Array ? b : new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const derive = async (pin: string, salt: string) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150_000 }, key, 256));
};
export const pinSupported = () => typeof crypto !== 'undefined' && !!crypto.subtle;
export const validPin = (pin: string) => /^\d{4,8}$/.test(pin);
export async function makePin(pin: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await derive(pin, salt) };
}
export const checkPin = async (pin: string, stored: { salt: string; hash: string }) => (await derive(pin, stored.salt)) === stored.hash;
