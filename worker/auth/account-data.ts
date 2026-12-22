/**
 * The login library's own records about one person, for "download my data" and
 * "delete my account". Never the secrets: no passkey public keys, no session tokens.
 */
export async function exportLoginData(db: D1Database, userId: string) {
  const [user, passkeys, logins] = await db.batch([
    db.prepare('SELECT "name", "email", "emailVerified", "createdAt", "updatedAt" FROM "user" WHERE "id" = ?').bind(userId),
    db.prepare('SELECT "name", "deviceType", "backedUp", "transports", "aaguid", "createdAt" FROM "passkey" WHERE "userId" = ?').bind(userId),
    db.prepare('SELECT "createdAt", "expiresAt", "ipAddress", "userAgent" FROM "session" WHERE "userId" = ?').bind(userId),
  ]);
  return { account: user?.results[0] ?? null, passkeys: passkeys?.results ?? [], logins: logins?.results ?? [] };
}

/** The login library files a pending code under "<purpose>-otp-<email>"; these are its purposes. */
const CODE_PURPOSES = ["sign-in", "email-verification", "forget-password"];

/**
 * The statements that remove a person's login: the user row (and by cascade every
 * passkey and login session) and any codes still waiting to be used. Returned rather
 * than run, so the caller can put them in the same all-or-nothing batch as the rest
 * of an account deletion.
 */
export async function deleteLoginStatements(db: D1Database, userId: string): Promise<D1PreparedStatement[]> {
  const user = await db.prepare('SELECT "email" FROM "user" WHERE "id" = ?').bind(userId).first<{ email: string }>();
  return [
    // Exactly this person's codes: matching on part of an address would also hit other people's.
    ...(user ? CODE_PURPOSES.map((purpose) => db.prepare('DELETE FROM "verification" WHERE "identifier" = ?').bind(`${purpose}-otp-${user.email}`)) : []),
    // A change of address in progress is filed under the user id.
    db.prepare(`DELETE FROM "verification" WHERE substr("identifier", 1, ?) = ?`).bind(`change-email-otp-${userId}:`.length, `change-email-otp-${userId}:`),
    db.prepare('DELETE FROM "user" WHERE "id" = ?').bind(userId),
  ];
}
