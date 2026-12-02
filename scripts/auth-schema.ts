// Prints the SQL for the login tables (user, session, passkey, ...), generated from
// the same settings the Worker uses. Run `npm run auth:schema` after upgrading
// better-auth and put any new statements in a new file under migrations/.
import { DatabaseSync } from "node:sqlite";
import { getMigrations } from "better-auth/db/migration";
import { buildAuthOptions } from "../worker/auth/options.ts";

const options = buildAuthOptions({
  database: new DatabaseSync(":memory:"),
  secret: "schema-generation-only",
  origin: "http://localhost",
});
const { compileMigrations } = await getMigrations(options);
console.log(await compileMigrations());
