import { useEffect, useState } from "react";
import { api } from "./api";
import { SingleWorkspace } from "./pages/SingleWorkspace";
import { parseRowLabels, parseVariantMap, parseVariantMetadata, toActiveDataset, type VariantMap } from "./utils/panelMetadata";
import type { ActiveDataset, FixtureSummary } from "./types";

const EMPTY: ActiveDataset = {
  id: "1000g-chr20-64x8192", name: "Loading 64-haplotype chr20 demo…", sourceType: "fixture", description: "", panelText: "64 1\n" + "0\n".repeat(64),
  rowCount: 64, siteCount: 1, allelesIncluded: false, alleles: [], rowsPreview: Array(64).fill("0"), revision: 1
};
const EMPTY_VARIANTS: VariantMap = { ref: new Uint8Array(), alt: new Uint8Array() };

export function App() {
  const [dataset, setDataset] = useState<ActiveDataset>(EMPTY);
  const [fixtures, setFixtures] = useState<FixtureSummary[]>([]);
  const [variants, setVariants] = useState<VariantMap>(EMPTY_VARIANTS);
  const [labels, setLabels] = useState<string[]>([]);
  const [startupError, setStartupError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([api.listFixtures(controller.signal), api.loadFixture("1000g-chr20-64x8192", controller.signal)])
      .then(([list, sample]) => {
        setFixtures(list.fixtures);
        setDataset(toActiveDataset(sample, 2));
        setVariants(sample.variantMapText
          ? parseVariantMap(sample.variantMapText)
          : sample.variantsTsv ? parseVariantMetadata(sample.variantsTsv) : EMPTY_VARIANTS);
        setLabels(sample.labelsTsv ? parseRowLabels(sample.labelsTsv) : []);
      }).catch((error: unknown) => {
        setStartupError(`Could not load the chromosome 20 demo. Check that the bundled panel and C backend are available. ${(error as Error).message}`);
      });
    return () => controller.abort();
  }, []);

  function activate(next: ActiveDataset, nextVariants: VariantMap = EMPTY_VARIANTS, nextLabels: string[] = []) {
    setDataset(next); setVariants(nextVariants); setLabels(nextLabels);
  }

  return <SingleWorkspace dataset={dataset} fixtures={fixtures} initialVariants={variants} initialLabels={labels} onDataset={activate} startupError={startupError} />;
}
