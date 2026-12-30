# Real phased genotype panels

The default website demo is a 64-row slice of 8,192 usable chromosome 20 SNPs
from 32 1000 Genomes Phase 3 samples: eight individuals each from ACB, CHS,
GBR, and PUR (four superpopulations). The balanced panel makes PBWT-versus-brute
search comparisons and a population-level sharing check more useful than an
eight-row example. The complete eligible chromosome 20 panel for four GBR
samples (eight rows) and an eight-row, 512-site preview are also available in
the dataset menu. The full compressed source VCF is not bundled; download it
from IGSR only if you want to regenerate the panels.

## Ready-to-upload demo

The `data/upload-demo/` folder contains a compact, real-data upload example:

- `1000genomes-chr20-upload-demo.txt` — normalized 8-haplotype × 32-SNP panel
- `1000genomes-chr20-upload-demo.variants.tsv` — marker coordinates and REF/ALT bases
- `1000genomes-chr20-upload-demo.haplotypes.tsv` — row-to-sample labels

Choose all three files together in **Load panel + optional metadata**. This is a
32-marker slice from the default panel: two phased haplotypes each from four
1000 Genomes individuals, HG00096 (GBR), HG00403 (CHS), HG00551 (PUR), and
HG01879 (ACB), at chr20:60,343–61,651. It demonstrates panel upload, REF/ALT
translation, named rows, matching, and tree rendering. Use the full 64 × 8,192
panel for the population-level case study and meaningful performance comparison.

## How the tree merge distance is calculated

For a selected window of `W` markers, let `L(i,j)` be the longest contiguous
exact-match run between haplotypes `i` and `j`. Their initial distance is

```text
d(i,j) = 1 - L(i,j) / W
```

Thus a full-window match has distance 0, while no shared marker has distance 1.
The tree repeatedly merges the two active clusters with the smallest distance.
After merging clusters `A` and `B`, their distance to another cluster `C` is
the size-weighted average

```text
d(A ∪ B, C) = (|A| × d(A,C) + |B| × d(B,C)) / (|A| + |B|)
```

This is average-linkage clustering. The value shown at a merge is its current
cluster distance, not a tunable “merge factor.” The tree visualizes these
distances; it does not alter the PBWT match results. The chart can use linear
spacing or a power scale: for normalized position `t` across the observed
distance range, power spacing plots `t²`. This gives the high-distance end more
room when merges bunch together there. Tick labels remain the original distance
values, and the scale changes only the drawing—not merge order or distance.

The C panel stores one bit per sample haplotype and marker. At each marker,
`0` means that marker's VCF REF base and `1` means its ALT base. These meanings
can vary at every site. The compact `.alleles.map` sidecar stores the complete
REF sequence and ALT sequence for the frontend toggle. The `.variants.tsv` and
`.haplotypes.tsv` files preserve positions and sample labels for translation.

## Clone and run the demo

The default panel and metadata are included in the repository:

```sh
git clone https://github.com/tanushpandya/DSA-PBL-.git
cd DSA-PBL-
./launch.sh
```

The default interactive panel takes 8,192 usable SNPs from 32 individuals. The
optional full-chromosome panel uses four GBR samples so all eligible markers
remain practical for the browser and C API.

## Regenerate the panel

The converter streams selected phased diploid samples into the normalized panel
and metadata files. `--max-sites 0` means no site limit. The full demo skips a
site if any selected sample has an unphased or missing genotype; indels and
multiallelic sites are skipped as well.

To regenerate a panel, download the optional source VCF from the official URL
below:

```sh
mkdir -p data/raw
curl -L --fail \
  https://ftp.1000genomes.ebi.ac.uk/vol1/ftp/release/20130502/ALL.chr20.phase3_shapeit2_mvncall_integrated_v5b.20130502.genotypes.vcf.gz \
  -o data/raw/ALL.chr20.phase3_shapeit2_mvncall_integrated_v5b.20130502.genotypes.vcf.gz
```

```sh
python3 tools/vcf_to_panel.py \
  data/raw/ALL.chr20.phase3_shapeit2_mvncall_integrated_v5b.20130502.genotypes.vcf.gz \
  data/1000genomes-chr20-full.txt \
  --rows data/1000genomes-chr20-full.haplotypes.tsv \
  --samples HG00096 HG00097 HG00099 HG00100 \
  --max-sites 0 --skip-invalid-sites
```

To regenerate the balanced 64-row demo, download the sample annotations from
the official panel URL below and pass them to `--sample-metadata`:

```sh
python3 tools/vcf_to_panel.py \
  data/raw/ALL.chr20.phase3_shapeit2_mvncall_integrated_v5b.20130502.genotypes.vcf.gz \
  data/1000genomes-chr20-64x8192.txt \
  --rows data/1000genomes-chr20-64x8192.haplotypes.tsv \
  --samples \
    HG00096 HG00097 HG00099 HG00100 HG00101 HG00102 HG00103 HG00105 \
    HG00403 HG00404 HG00406 HG00407 HG00409 HG00410 HG00419 HG00421 \
    HG01879 HG01880 HG01882 HG01883 HG01885 HG01886 HG01889 HG01890 \
    HG00551 HG00553 HG00554 HG00637 HG00638 HG00640 HG00641 HG00731 \
  --sample-metadata data/raw/integrated_call_samples_v3.20130502.ALL.panel \
  --max-sites 8192 --skip-invalid-sites
```

Translate match intervals back into sample labels and nucleotide alleles with:

```sh
python3 tools/panel_to_alleles.py \
  data/1000genomes-chr20-64x8192.txt \
  data/1000genomes-chr20-64x8192.haplotypes.tsv \
  data/1000genomes-chr20-64x8192.txt.variants.tsv \
  data/chr20-alleles.tsv
```

The source is the official [1000 Genomes Phase 3 chromosome 20 phased VCF at
IGSR/EMBL-EBI](https://ftp.1000genomes.ebi.ac.uk/vol1/ftp/release/20130502/ALL.chr20.phase3_shapeit2_mvncall_integrated_v5b.20130502.genotypes.vcf.gz).
Population labels use the official
[1000 Genomes sample panel](https://ftp.1000genomes.ebi.ac.uk/vol1/ftp/release/20130502/integrated_call_samples_v3.20130502.ALL.panel);
download it as `data/raw/integrated_call_samples_v3.20130502.ALL.panel` to use
the reproducible command above. The converter copies `pop` and `super_pop`
fields into row metadata with `--sample-metadata`.
The compressed archive is about 327 MB. The 0/1 encoding is marker-wise
REF/ALT. In the UI, **REF/ALT** uses each marker's actual metadata. The
separate **ATGC (2-bit)** display pairs adjacent panel bits as
`00→A`, `01→T`, `10→G`, `11→C`. If the site count is odd, a final `0` is
added only to this display encoding; the stored panel and matching algorithms
are unchanged.

## Validate a real-data result

Run the independent check from the repository root:

```sh
make validate-real-data
```

The validator scans all 2,016 haplotype pairs directly, compares every
maximal exact-match interval at length 12 with the C PBWT output, and then
compares each pair's longest run within versus across the four selected
populations. This is an exploratory population-level signal on the first
8,192 usable SNPs, not a clinical result or an individual-ancestry claim.
For the bundled panel, both methods return the same 269,356 maximal intervals.
The mean longest exact run is 908.2 markers within the selected populations
versus 755.9 between them (20.2% longer; cross-individual pairs only). This is
a descriptive result for this selected sample, not a population-genetics
significance test.
