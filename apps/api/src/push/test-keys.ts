import { b64urlDecode } from "./web-push"

/** Test helpers: throwaway keys in the formats Apple and Google hand out, and JWT checks. */

function toPem(der: ArrayBuffer): string {
  const b64 = Buffer.from(der).toString("base64")
  return `-----BEGIN PRIVATE KEY-----\n${b64.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`
}

/** Like an APNs .p8 file: a P-256 key in PKCS #8 PEM. */
export async function makeP8(): Promise<{ pem: string; publicKey: CryptoKey }> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair
  return { pem: toPem((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer), publicKey: pair.publicKey }
}

/** Like a Firebase service account key file. */
export async function makeServiceAccount(): Promise<{ json: string; publicKey: CryptoKey }> {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair
  const json = JSON.stringify({
    type: "service_account",
    project_id: "personal-test",
    private_key_id: "key123",
    private_key: toPem((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer),
    client_email: "push@personal-test.iam.gserviceaccount.com",
    token_uri: "https://oauth2.googleapis.com/token",
  })
  return { json, publicKey: pair.publicKey }
}

export type DecodedJwt = { header: Record<string, unknown>; claims: Record<string, unknown>; valid: boolean }

export async function verifyJwt(jwt: string, publicKey: CryptoKey): Promise<DecodedJwt> {
  const [h, c, s] = jwt.split(".") as [string, string, string]
  const decode = (part: string) => JSON.parse(new TextDecoder().decode(b64urlDecode(part))) as Record<string, unknown>
  const algorithm = publicKey.algorithm.name === "ECDSA" ? { name: "ECDSA", hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5" }
  const valid = await crypto.subtle.verify(algorithm, publicKey, b64urlDecode(s) as BufferSource, new TextEncoder().encode(`${h}.${c}`))
  return { header: decode(h), claims: decode(c), valid }
}
