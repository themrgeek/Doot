const encoder = new TextEncoder();
// The shared code protects both SDP fingerprints. A wrong code fails before
// a data channel opens. WebRTC then encrypts the actual chat and file bytes.
export async function chatKey(code: string, id: string) {
  const base = await crypto.subtle.importKey(
    "raw",
    encoder.encode(code),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: encoder.encode(id),
      iterations: 600000,
      hash: "SHA-256",
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(key: CryptoKey, sdp: string, sender: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(sender) },
    key,
    encoder.encode(sdp),
  );
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(bytes)));
}
export async function unseal(key: CryptoKey, sdp: string, sender: string) {
  const bytes = Uint8Array.from(atob(sdp), (ch) => ch.charCodeAt(0));
  const result = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.slice(0, 12),
      additionalData: encoder.encode(sender),
    },
    key,
    bytes.slice(12),
  );
  return new TextDecoder().decode(result);
}
