// Compact, noninteractive excerpts of the agent's Markdown. Keep the source for the full report.
export function messagePreview(text: string) {
  return text
    .replace(/^ {0,3}(?:#{1,6}|[-*+])\s+/gm, "")
    .replace(/!?\[([^\]\n]+)\]\((?:[^()\n]|\([^()\n]*\))+\)/g, "$1")
    .replace(/(\*\*|__|~~)(\S(?:[^\n]*?\S)?)\1/g, "$2")
    .replace(/\x60([^\x60\n]+)\x60/g, "$1")
    .trim();
}
