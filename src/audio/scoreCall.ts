/** The score called out loud before each serve, in the browser's own voice. */

const NUMBER_WORDS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' ',
  );

/** "4-2-1" as it's said: "four, two, one". */
export const scoreWords = (call: string): string =>
  call
    .split('-')
    .map((n) => NUMBER_WORDS[Number(n)] ?? n)
    .join(', ');

let primed = false;
/** Phones only let a page speak once it has spoken in answer to a tap: a silent word, the first time. */
export function primeSpeech(): void {
  if (primed || !('speechSynthesis' in window)) return;
  primed = true;
  speakScore('', 0);
}

export function speakScore(call: string, volume: number): void {
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(scoreWords(call));
    u.rate = 1.1;
    u.volume = volume;
    window.speechSynthesis.speak(u);
  } catch {
    // Speech not available: the score is always on screen too.
  }
}
