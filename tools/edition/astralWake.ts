// Astral edition. Require an initial, standalone wake word for every new command.
export function wakeCommand(utterance: string): string | null {
  const prefix = /^[\s,.:;!?“"‘'—-]*(?:(?:hey|hi|okay|ok)[\s,.:;!?—-]+)?astral(?=$|[\s,.:;!?“”"'’—-])[\s,.:;!?“”"'’—-]*/i;
  const match = prefix.exec(utterance);
  if (!match) return null;
  return utterance.slice(match[0].length).trim() || null;
}

export function shortAnswer(utterance: string, expires: number, now: number): string | null {
  if (now >= expires) return null;
  const match = /^\s*(yes|no|cancel)(?:[, ]+please)?[.!?,\s]*$/i.exec(utterance);
  if (!match) return null;
  return match[1].toLowerCase() === 'yes' ? 'yes' : 'no';
}
