// Astral edition. Require an initial, standalone wake word for every new command.
export function wakeCommand(utterance: string): string | null {
  const prefix = /^[\s,.:;!?“"‘'—-]*(?:(?:hey|hi|okay|ok)[\s,.:;!?—-]+)?astral(?=$|[\s,.:;!?“”"'’—-])[\s,.:;!?“”"'’—-]*/i;
  const match = prefix.exec(utterance);
  if (!match) return null;
  return utterance.slice(match[0].length).trim() || null;
}
