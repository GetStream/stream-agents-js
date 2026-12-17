/** What skills are working on, in words: "Working on web search and calendar", or undefined for none. */
export function workingLabel(skills: readonly string[]): string | undefined {
  return skills.length > 0
    ? `Working on ${skills.map(skillWords).join(' and ')}`
    : undefined;
}

/** A skill's name in words: `trip_planning` is "trip planning". */
export function skillWords(skill: string): string {
  return skill.replace(/_/g, ' ');
}

/** A tool's name in words: `get_live_weather` is "Get live weather", `searchDocs` "Search docs". */
export function humanized(name: string): string {
  let spaced = '';
  let previous = '';
  for (const character of name) {
    if (
      previous &&
      /[\p{Ll}\p{N}]/u.test(previous) &&
      /\p{Lu}/u.test(character)
    ) {
      spaced += ' ';
    }
    spaced += character === '_' || character === '-' ? ' ' : character;
    previous = character;
  }
  const words = spaced.split(/\s+/).filter(Boolean).join(' ').toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'Running tool';
}
