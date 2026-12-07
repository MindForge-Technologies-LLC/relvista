import "server-only";
function keyBytes() {
  const value = process.env.CRM_ENCRYPTION_KEY?.trim();
  if (!value || !/^[a-f0-9]{64}$/i.test(value))
    throw new Error("CRM_ENCRYPTION_KEY must be 32 random bytes in hex");
  return Uint8Array.from(value.match(/../g)!, (v) => parseInt(v, 16));
}
async function key() {
  return crypto.subtle.importKey("raw", keyBytes(), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
const encode = (v: Uint8Array) => Buffer.from(v).toString("base64url");
/** Binding ciphertext to its purpose and tenant prevents credential swapping. */
export async function seal(value: string, scope: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(scope) },
    await key(),
    new TextEncoder().encode(value),
  );
  return `${encode(iv)}.${encode(new Uint8Array(data))}`;
}
export async function unseal(value: string, scope: string) {
  const [iv, data] = value.split(".");
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: Buffer.from(iv, "base64url"),
        additionalData: new TextEncoder().encode(scope),
      },
      await key(),
      Buffer.from(data, "base64url"),
    ),
  );
}
