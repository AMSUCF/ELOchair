import { fileURLToPath } from "node:url";

/**
 * Where the repository keeps the pictures of the pages it holds (spec 06, §1.9): a directory
 * for each page, named as the page is (`conferencePages` in packages/schema). Beside the
 * server's code, in the checkout and in the built image alike: this file is directly under
 * `src`, and the bundle it is built into directly under `dist`.
 */
export const PAGE_ASSETS_DIR = fileURLToPath(new URL("../assets/pages/", import.meta.url));
