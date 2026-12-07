/*
 * Who is calling. The API only verifies tokens; it never sees passwords.
 *   dev:  a throwaway signing key made at startup, tokens from POST /v1/dev/login
 *   jwks: ID tokens from Amazon Cognito (or any OIDC provider), checked against its public keys
 */
import { createLocalJWKSet, createRemoteJWKSet, exportJWK, generateKeyPair, jwtVerify, SignJWT, type JWTPayload } from "jose";

export interface Identity {
  subject: string;
  email: string;
  name: string;
  /** Whether the provider has confirmed the email address (always true for dev tokens). */
  emailVerified: boolean;
}

export interface Authenticator {
  verify(token: string): Promise<Identity>;
  issueDevToken?(email: string, name?: string): Promise<string>;
}

const DEV_ISSUER = "a-image-dev";
const DEV_AUDIENCE = "a-image";

function toIdentity(p: JWTPayload): Identity {
  const email = typeof p.email === "string" ? p.email.toLowerCase() : "";
  if (!p.sub || !email) throw new Error("token is missing sub or email");
  const name = (typeof p.name === "string" && p.name) ||
    (typeof p["cognito:username"] === "string" && p["cognito:username"]) || email.split("@")[0]!;
  return { subject: p.sub, email, name: name.slice(0, 60), emailVerified: p.email_verified === true || p.email_verified === "true" };
}

export async function devAuthenticator(): Promise<Authenticator> {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "dev", alg: "ES256" };
  const keys = createLocalJWKSet({ keys: [jwk] });
  return {
    async verify(token) {
      const { payload } = await jwtVerify(token, keys, { issuer: DEV_ISSUER, audience: DEV_AUDIENCE });
      return toIdentity(payload);
    },
    async issueDevToken(email, name) {
      return new SignJWT({ email: email.toLowerCase(), name: name ?? email.split("@")[0], email_verified: true })
        .setProtectedHeader({ alg: "ES256", kid: "dev" })
        .setSubject(`dev|${email.toLowerCase()}`)
        .setIssuer(DEV_ISSUER).setAudience(DEV_AUDIENCE)
        .setIssuedAt().setExpirationTime("7d")
        .sign(privateKey);
    },
  };
}

export function jwksAuthenticator(o: { jwksUrl: string; issuer: string; audience: string }): Authenticator {
  const keys = createRemoteJWKSet(new URL(o.jwksUrl));
  return {
    async verify(token) {
      const { payload } = await jwtVerify(token, keys, { issuer: o.issuer, audience: o.audience });
      return toIdentity(payload);
    },
  };
}
