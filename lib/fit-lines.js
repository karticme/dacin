const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const TAIL_LENGTH = 7;

/**
 * Breaks a name into lines and shortens it in the middle when it needs more, so that its end with
 * the extension stays readable.
 * @param {string} value
 * @param {number} lineCount
 * @param {(text: string) => boolean} fits - Whether a text fits on one line
 * @returns {string} at most `lineCount` lines, separated by "\n"
 */
export function fitLines(value, lineCount, fits) {
  const lines = [];
  // Split like this, letters with marks and emoji stay whole.
  let rest = Array.from(segmenter.segment(value), ({ segment }) => segment);
  const text = (count) => rest.slice(0, count).join("");

  // The most characters that fit, given what the line would hold with that many.
  const longest = (max, lineWith) => {
    let low = 0;
    let high = max;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(lineWith(middle))) low = middle;
      else high = middle - 1;
    }
    return low;
  };

  while (lines.length < lineCount - 1 && !fits(text())) {
    const count = Math.max(1, longest(rest.length, text));
    lines.push(text(count).trimEnd());
    rest = rest.slice(count);
    while (rest[0] === " ") rest.shift();
  }
  if (!fits(text())) {
    const tail = `…${rest.slice(-TAIL_LENGTH).join("")}`;
    const shortened = (count) => text(count).trimEnd() + tail;
    return [
      ...lines,
      shortened(longest(Math.max(0, rest.length - TAIL_LENGTH), shortened)),
    ].join("\n");
  }
  return [...lines, text()].join("\n");
}
