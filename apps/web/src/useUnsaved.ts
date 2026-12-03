import { useCallback, useEffect, useState } from "react";
import { browserStore, forgetPerson, keepUnsaved, type UnsavedValues } from "./unsaved";

/** How long typing pauses before the buffer is written. Leaving the page writes it at once. */
const DELAY_MS = 400;

/**
 * Each person's sign-outs in this tab. What every tab shares is the person's token in the store
 * (unsaved.ts), which a sign-out replaces; this count also ends that person's forms in this tab
 * where the store could not be written to.
 */
const signOutsHere = new Map<string, number>();
const signOutsHereOf = (personId: string | null) =>
  personId === null ? 0 : (signOutsHere.get(personId) ?? 0);

/** On sign-out: remove everything this person left unsaved in this browser, in every tab. */
export function forgetUnsaved(personId: string) {
  signOutsHere.set(personId, signOutsHereOf(personId) + 1);
  forgetPerson(browserStore(), personId);
}

/**
 * A form's unsaved changes, kept in this browser (see unsaved.ts). `found` is what an earlier
 * visit left for whoever the form was for when it was first drawn, read once; the form puts it
 * back and says so. `keep` records the changes as they are now (none removes the buffer), with
 * the saved values they were made on where the record has no versions. `drop` ends it: the
 * record can no longer be edited.
 *
 * `personId` is whose the form is: null while it is nobody's (nobody is signed in, or the
 * person looking may not change what the form is about). It is followed while the form is on
 * the page (keepUnsaved in unsaved.ts has the rule): from the moment the form is someone's,
 * what they type is kept; from the moment it is not, nothing more is written for them.
 *
 * A sign-out of this person in this browser, in this tab or any other, ends it too: what is
 * waiting to be written is dropped, and nothing is written after it. Someone else signing out
 * of the same browser does not: this person's text goes on being kept.
 */
export function useUnsaved(personId: string | null, scope: string) {
  // One keeper for as long as the form is on the page. It opens on whoever the form is for
  // when it is first drawn, and what an earlier visit left for them is read then.
  const [{ keeper, found }] = useState(() => {
    const made = keepUnsaved({
      store: browserStore,
      delayMs: DELAY_MS,
      signOutsOf: signOutsHereOf,
    });
    return { keeper: made, found: made.follow(personId, scope) };
  });

  // Whose the form is, each time that may have changed. This runs before the form's own
  // effects, which are declared after it: by the time the form keeps or drops anything, the
  // keeper knows whose it is.
  useEffect(() => {
    keeper.follow(personId, scope);
  }, [keeper, personId, scope]);

  // A phone may close a hidden tab without another word: write before that can happen.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") keeper.flush();
    };
    // Another tab changed the store. If it replaced or removed this person's token (a sign-out),
    // or emptied the store, what waits here to be written is dropped at once, and not only at
    // the next attempt to write. Anything else it did there, another person's sign-out
    // included, is not ours.
    const stored = (event: StorageEvent) => {
      if (event.storageArea !== null && event.storageArea !== browserStore()) return;
      keeper.changedElsewhere(event.key);
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", keeper.flush);
    window.addEventListener("storage", stored);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", keeper.flush);
      window.removeEventListener("storage", stored);
      keeper.flush();
    };
  }, [keeper]);

  const keep = useCallback(
    (values: UnsavedValues, version: number | null, bases?: UnsavedValues) =>
      keeper.keep(values, version, bases),
    [keeper],
  );
  const drop = useCallback(() => keeper.drop(), [keeper]);
  return { found, keep, drop };
}
