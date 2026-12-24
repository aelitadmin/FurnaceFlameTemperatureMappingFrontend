const AES_GCM_TAG_LENGTH = 16;
const AES_GCM_NONCE_LENGTH = 12;

export async function initCrypto(transitKeyBase64, transitOutKeyBase64) {
  const transitKey = base64ToBytes(transitKeyBase64);
  const transitOutKey = base64ToBytes(transitOutKeyBase64 || transitKeyBase64);
  return { transitKey, transitOutKey };
}

export async function encryptRequest(data, cryptoState) {
  const nonce = crypto.getRandomValues(new Uint8Array(AES_GCM_NONCE_LENGTH));
  const plaintext = new TextEncoder().encode(JSON.stringify(data));

  const key = await crypto.subtle.importKey(
    'raw',
    cryptoState.transitKey,
    'AES-GCM',
    false,
    ['encrypt']
  );

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    key,
    plaintext
  );

  const ct = new Uint8Array(encrypted.slice(0, -AES_GCM_TAG_LENGTH));
  const tag = new Uint8Array(encrypted.slice(-AES_GCM_TAG_LENGTH));

  return {
    iv: bytesToBase64(nonce),
    tag: bytesToBase64(tag),
    ct: bytesToBase64(ct)
  };
}

export async function decryptEnvelope(encryptedData, cryptoState) {
  const iv = base64ToBytes(encryptedData.iv);
  const tag = base64ToBytes(encryptedData.tag);
  const ct = base64ToBytes(encryptedData.ct);

  const ciphertext = new Uint8Array(ct.length + tag.length);
  ciphertext.set(ct);
  ciphertext.set(tag, ct.length);

  const key = await crypto.subtle.importKey(
    'raw',
    cryptoState.transitOutKey,
    'AES-GCM',
    false,
    ['decrypt']
  );

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv },
    key,
    ciphertext
  );

  const plaintext = new TextDecoder().decode(decrypted);
  return JSON.parse(plaintext);
}

function base64ToBytes(base64) {
  const normalized = base64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binaryString = atob(padded);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes) {
  const chunkSize = 0x8000;
  let binaryString = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binaryString += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binaryString);
}
