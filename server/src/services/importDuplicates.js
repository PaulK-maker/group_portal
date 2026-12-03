function normalizedName(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function keys(row) {
  const personKeys = [];
  if (row.membershipId) personKeys.push(['member', String(row.membershipId)]);
  const name = normalizedName(row.sourceName);
  if (name) personKeys.push(['name', name]);
  return personKeys.map((person) => JSON.stringify([row.category, row.reportingMonth, ...person]));
}

export function possibleImportDuplicates(candidates, existing) {
  const index = new Map();
  for (const row of [...existing, ...candidates]) {
    for (const key of keys(row)) {
      if (!index.has(key)) index.set(key, new Set());
      index.get(key).add(String(row.id));
    }
  }
  return Object.fromEntries(candidates.map((candidate) => {
    const matches = new Set();
    for (const key of keys(candidate)) {
      for (const id of index.get(key)) {
        if (id !== String(candidate.id)) matches.add(id);
      }
    }
    return [String(candidate.id), [...matches].sort()];
  }));
}
