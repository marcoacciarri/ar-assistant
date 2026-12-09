/**
 * The login library's own records about one person, for "download my data" and
 * "delete my account". Never the secrets: no passkey public keys, no session tokens.
 */
export async function exportLoginData(db: D1Database, userId: string) {
  const [user, passkeys, logins] = await db.batch([
    db.prepare('SELECT "email", "emailVerified", "createdAt" FROM "user" WHERE "id" = ?').bind(userId),
    db.prepare('SELECT "name", "deviceType", "backedUp", "createdAt" FROM "passkey" WHERE "userId" = ?').bind(userId),
    db.prepare('SELECT "createdAt", "expiresAt", "ipAddress", "userAgent" FROM "session" WHERE "userId" = ?').bind(userId),
  ]);
  return { account: user?.results[0] ?? null, passkeys: passkeys?.results ?? [], logins: logins?.results ?? [] };
}

/** Removes the person's login: the user row, and by cascade every passkey and login session. */
export async function deleteLogin(db: D1Database, userId: string) {
  const user = await db.prepare('SELECT "email" FROM "user" WHERE "id" = ?').bind(userId).first<{ email: string }>();
  await db.batch([
    // Pending sign-in codes are filed under the email address.
    ...(user ? [db.prepare('DELETE FROM "verification" WHERE "identifier" LIKE ?').bind(`%${user.email}%`)] : []),
    db.prepare('DELETE FROM "user" WHERE "id" = ?').bind(userId),
  ]);
}
