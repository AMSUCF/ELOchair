import { z } from "zod";
import { Id } from "./domain";
import { FONT_PAIR_KEYS, HEX_COLOUR } from "./lookParts";

/*
 * A conference's look (spec 06, step 3), as it is stored: every part optional, and a look
 * with no part is the look the conference always had. Nothing in it is a style sheet, a font
 * file or an address: a colour is six hexadecimal digits, the fonts are a key of the app's
 * own list, and the logo is the id of a picture the conference added.
 */

const Colour = z
  .string()
  .regex(HEX_COLOUR, "a colour as # and six hexadecimal digits")
  .transform((hex) => hex.toLowerCase());

export const ConferenceLook = z
  .object({
    /** The accent: links, numbers and buttons on the page's own grounds, in each theme. */
    accent: z.object({ light: Colour, dark: Colour }).strict().optional(),
    /** A pair of fonts from the app's list (FONT_PAIRS). */
    fonts: z.enum(FONT_PAIR_KEYS).optional(),
    /** The picture that stands in the header beside the site's own mark. */
    logo: Id.optional(),
  })
  .strict();
export type ConferenceLook = z.infer<typeof ConferenceLook>;

/** What a chair sends to change the look: the look, and the version it was chosen on. */
export const LookInput = z.object({ version: z.int().min(0), look: ConferenceLook }).strict();
export type LookInput = z.infer<typeof LookInput>;
