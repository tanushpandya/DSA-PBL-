import type { ActiveDataset, FixtureLoadedResponse } from "../types";

export interface VariantMap {
  ref: Uint8Array;
  alt: Uint8Array;
}

function makeVariantMap(ref: string, alt: string): VariantMap {
  return {
    ref: Uint8Array.from(ref, (base) => base.charCodeAt(0)),
    alt: Uint8Array.from(alt, (base) => base.charCodeAt(0))
  };
}

export function parsePanel(panelText: string): string[] {
  return panelText.trim().split(/\r?\n/).slice(1).filter(Boolean);
}

export function toActiveDataset(response: FixtureLoadedResponse, revision: number): ActiveDataset {
  return {
    id: response.id,
    name: response.name,
    sourceType: "fixture",
    description: response.description,
    panelText: response.panelText,
    rowCount: response.rowCount,
    siteCount: response.siteCount,
    allelesIncluded: response.allelesIncluded,
    alleles: response.alleles ?? [],
    rowsPreview: parsePanel(response.panelText).slice(0, 64),
    revision
  };
}

export function parseVariantMap(text: string): VariantMap {
  const firstLineEnd = text.indexOf("\n");
  const secondLineEnd = text.indexOf("\n", firstLineEnd + 1);
  const refLine = text.slice(0, firstLineEnd < 0 ? text.length : firstLineEnd).trimEnd();
  const altLine = text.slice(firstLineEnd + 1, secondLineEnd < 0 ? text.length : secondLineEnd).trimEnd();
  return makeVariantMap(refLine, altLine);
}

export function parseVariantMetadata(text: string): VariantMap {
  const refs: string[] = [];
  const alts: string[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const columns = lines[i].split("\t");
    if (columns[4]?.length === 1 && columns[5]?.length === 1) {
      refs.push(columns[4]);
      alts.push(columns[5]);
    }
  }
  return makeVariantMap(refs.join(""), alts.join(""));
}

export function parseRowLabels(text: string): string[] {
  const [, ...lines] = text.trim().split(/\r?\n/);
  return lines.map((line) => {
    const [row, sample, haplotype, population, superPopulation] = line.split("\t");
    const group = superPopulation ? ` [${superPopulation}${population ? `/${population}` : ""}]` : "";
    return `row ${row}: ${sample}${group} haplotype ${haplotype}`;
  });
}
