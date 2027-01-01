export function tagListError(tags: readonly string[]) {
  if (tags.some((tag) => !tag.trim())) return "Tags cannot be empty.";
  if (new Set(tags.map((tag) => tag.toLowerCase())).size !== tags.length)
    return "Remove duplicate tags.";
}
