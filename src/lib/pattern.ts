import { ere, type Matcher } from '../hooks/core/ere.mjs';

/** The matcher for the value of a WF_*_REGEX key, read the way the hooks read it (a POSIX ERE on a linear-time matcher with a work budget, one line at a time, as grep does).
 *  null when the key is empty or absent, or when the hooks refuse the pattern (a back-reference, an invalid range, an unmatched parenthesis): every caller then says "empty or not usable", as before. */
export const patternOf = (src: string | undefined): Matcher | null => (src === undefined || src === '' ? null : ere(src));
