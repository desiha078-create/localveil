/**
 * Production LocalVeil licensee verification key.
 *
 * Only this public key is shipped in the repository and runtime. The matching
 * Ed25519 private key is kept outside the repository at
 * %USERPROFILE%\.localveil-issuer\official-private.pem (or the equivalent
 * $HOME/.localveil-issuer/official-private.pem path) and must never be
 * committed, embedded in a build, or copied into a release package.
 */
export const OFFICIAL_LICENSE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAK4PS6tw51jSJRZ7OUNeu8cKFkdCv/bY6VCPo0bDIU6Q=
-----END PUBLIC KEY-----
`;
