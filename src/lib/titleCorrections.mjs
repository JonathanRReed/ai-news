import verifiedCorrections from "../data/title-corrections.json" with { type: "json" };

const corrections = new Map(verifiedCorrections.map((row) => [`${row.sourceKey}\n${row.url}`, row]));

export function correctedTitleFields(sourceKey, url, title) {
  const correction = corrections.get(`${sourceKey}\n${url}`);
  return correction?.recorded === title ? { title: correction.title, stored_title: title } : { title };
}
