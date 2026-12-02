import type { AddressFacts } from "@elochair/policy";
import { and, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { loginTokens, people } from "../db/schema";
import { toPerson } from "../repo";

/**
 * What the address check (spec 05, §1.3) is decided from, for a real proposal: the person who
 * holds the address, if any, and whether anyone has ever signed in with it. The policy turns
 * this into one word (projectAddressCheck) and gives out nothing else of it. `email` is the
 * address as it is stored: lowercased (normalizeEmail).
 *
 * A sign-in is read from the sign-in links and codes that were used: those rows are kept, and
 * a session is opened by nothing else.
 */
export async function addressFacts(db: Db, email: string): Promise<AddressFacts> {
  const [row] = await db.select().from(people).where(eq(people.email, email));
  const [used] = await db
    .select({ id: loginTokens.id })
    .from(loginTokens)
    .where(and(eq(loginTokens.email, email), isNotNull(loginTokens.usedAt)))
    .limit(1);
  return {
    person: row ? toPerson(row) : null,
    signedIn: used !== undefined,
    testPersonHere: false,
  };
}
