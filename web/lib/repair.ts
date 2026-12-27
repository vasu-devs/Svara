// The deterministic path in SpeechService.cleanEnglish, without the optional
// desktop neural tagger. Keep intentional quotes and refusals literal.
import { speechParts } from "../../engine/vendor/t3code/apps/server/src/speech/cleanup/spokenRepairs.ts";
import { capitalizePronoun, removeSpeechFillerWords } from "../../engine/vendor/t3code/apps/server/src/speech/fillerWords.ts";

export function repair(heard: string) {
  return speechParts(capitalizePronoun(heard.trim()), [])
    .map((part) => part.literal ? part.text : removeSpeechFillerWords(part.text, "en"))
    .filter(Boolean)
    .join(" ");
}
