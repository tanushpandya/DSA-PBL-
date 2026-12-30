# PBWT-Implementation-in-C & PBWT Studio

## PBWT Studio — Haplotype Similarity Analysis (Interactive GUI)

**PBWT Studio** pairs a C11 Positional Burrows–Wheeler Transform (PBWT) implementation with a focused React workspace and Node HTTP bridge. The workspace selects and displays haplotype panels, compares PBWT with brute force, and builds a similarity tree.

### Quick Launch (Classroom / Demo Ready)

**Prerequisites:** A C11 compiler (`gcc` / `clang`) and Node.js 18+. The default panels and metadata are bundled, so no dataset download is needed to run the demo.

The optional source VCF is available from IGSR if you want to regenerate datasets; see the [dataset guide](tools/genomics/README.md).

#### Windows (PowerShell)
```powershell
.\launch.ps1
```
This automatically locates `gcc` (including MSYS2 `C:\msys64\ucrt64\bin`), compiles `build/pbwt-studio-api.exe` and `build/pbwt.exe`, installs/builds the frontend if needed, starts the localhost server at `http://127.0.0.1:4173`, and opens the browser.

#### Linux / macOS
```sh
chmod +x launch.sh
./launch.sh
```
Then open `http://127.0.0.1:4173`.

After changing source files, rebuild existing binaries and the frontend bundle with
`REBUILD=1 ./launch.sh` (Linux/macOS) or `.\launch.ps1 -Rebuild` (PowerShell).

#### Development Mode (Optional Hot Reload)
```sh
# Terminal 1: compile C backend & start API bridge on :4173
make studio-api
node server/server.mjs

# Terminal 2: start Vite dev server on :5173 (proxies /api to :4173)
npm --prefix frontend run dev
```

### Single-page workspace modules

| Workspace area | Responsibility | Source |
| --- | --- | --- |
| Dataset and haplotypes | Select a fixture or upload a panel with optional VCF metadata; toggle binary or allele display; view 40, 80, 160, or all sites; switch between marker sorting and final PBWT order | frontend/src/pages/SingleWorkspace.tsx, frontend/src/utils/panelMetadata.ts |
| Search and timing | Run PBWT and brute force for a selected row and display measured C runtime, match count, and runtime difference | c/api/studio_handler_matches.c, c/core/matching.c |
| Similarity tree | Use the right workspace area for the SVG tree; leaves show compact row or haplotype labels | c/api/studio_handler_tree.c, c/core/tree.c, frontend/src/components/SimilarityDendrogram.tsx |
| HTTP bridge | Serve the frontend, load fixtures, and launch the C JSON process for each request | server/server.mjs, server/c_backend.mjs |

### API endpoints

- GET /api/health — C backend and static build status
- GET /api/fixtures and GET /api/fixtures/:id — List and load bundled panels with optional metadata
- GET /api/inspector — C declarations extracted from source files
- GET /api/historical-benchmarks — Recorded results from report/benchmark.txt
- POST /api/dataset/validate and POST /api/dataset/generate — Panel validation and synthetic generation
- POST /api/pbwt/trace — PBWT trace frames (bounded to 128 rows and 64 markers)
- POST /api/matches — PBWT or brute-force match results
- POST /api/top-k and POST /api/nearest — Ranking and nearest-match operations
- POST /api/tree — Pairwise distances, clustering nodes, graph adjacency, and duplicate-row index (up to 64 rows)
- POST /api/benchmark — Repeated C timing and correctness verification

### Limits and troubleshooting

- Similarity tree: C clustering is capped at 64 rows because it uses an O(M²) distance matrix and O(M³) clustering. The workspace sends an evenly spaced 64-row sample for larger panels.
- Input: the app reads normalized M N binary panels. Use the VCF conversion scripts for phased biallelic SNP data; direct VCF parsing is not performed in the C engine.
- Windows compiler: launch.ps1 checks the MSYS2 UCRT64 GCC location. Add another GCC directory to PATH if needed.
- Port conflict: use port 4180 with launch.ps1 or PORT=4180 ./launch.sh.

---

## Project goal

The CLI uses the positional Burrows–Wheeler transform (PBWT) and its divergence array to report maximal exact matches between haplotypes. It also supports nearest matches, top-`K` matches, and a similarity tree. The [benchmark report](report/benchmark.txt) compares PBWT output, runtime, and peak memory with an independent brute-force matcher. [Durbin’s PBWT paper](https://doi.org/10.1093/bioinformatics/btu014)

## Repository layout

For a hands-on tour of the implementation, see the [code walkthrough](docs/code-walkthrough.md).
For the current application architecture, block diagram, and request execution flow, see the [codebase architecture guide](docs/codebase-architecture.md).
For a student-focused guide to the C backend, its data structures, and build targets, see the [C backend guide](docs/c-backend-guide.md).

```text
├── c/
│   ├── core/                PBWT, matching, tree, panel, and shared C types
│   ├── cli/                 Terminal programs that call the core
│   └── api/                 JSON process wrapper and endpoint handlers
├── server/                  HTTP wrapper that starts the C API process
├── frontend/                Browser UI and API client
├── data/                    Bundled phased panel and metadata
├── tools/                   VCF converters and Python utilities
├── tests/                   Regression checks and fixtures
├── docs/                    Reading guides, architecture flow, and SVG diagram
├── report/                  Benchmark results and reproduction commands
└── Makefile                 Build commands for each C entry point
```

## Implemented features

- **PBWT construction and divergence tracking:** stable-partition the haplotype order at each marker and track shared suffix starts.
- **Exact and nearest matching:** report maximal aligned runs using zero-based, half-open marker intervals.
- **Top-`K` matching:** retain the longest qualifying matches in a bounded binary min-heap.
- **Independent brute-force reference:** compare match output and measure runtime against PBWT.
- **Similarity tree:** set pair distance to `1 - longest exact run / window length`, then cluster with size-weighted average linkage. The SVG offers linear or power (`t²`) spacing while keeping true distance tick labels.
- **Similarity graph:** expose pairs below a selected normalized distance threshold as a compact adjacency list.
- **Duplicate-row hash index:** `c/core/tree.c` uses an open-addressed hash table to map identical haplotype sequences in the selected marker window to representative rows.

## Real phased genotype data

The default demo uses 64 phased haplotypes across 8,192 chromosome 20 SNPs from 32 1000 Genomes Phase 3 individuals: eight each from ACB, CHS, GBR, and PUR (representing AFR, EAS, EUR, and AMR superpopulations). The complete chromosome 20 panel for four samples and the smaller 8 × 512 preview are also in the dataset menu.

The case study asks whether longest exact haplotype-sharing runs are descriptively longer within these selected populations than across them. At minimum length 12, the C PBWT and an independent direct scan agree on all 269,356 maximal intervals across 2,016 haplotype pairs. Mean longest run is 908.2 markers within populations versus 755.9 across populations (20.2% longer; cross-individual pairs only). This is exploratory—not a significance test, clinical result, or individual-ancestry inference. Reproduce the check with `make validate-real-data`; the source VCF is optional and can be downloaded from IGSR for regeneration.

For an upload walkthrough, choose the [8 × 32 panel](data/upload-demo/1000genomes-chr20-upload-demo.txt), [variant metadata](data/upload-demo/1000genomes-chr20-upload-demo.variants.tsv), and [haplotype labels](data/upload-demo/1000genomes-chr20-upload-demo.haplotypes.tsv) together in the file picker. The [dataset guide](tools/genomics/README.md) explains the tree merge-distance formula and validation details. For phased biallelic VCF conversion, see [`tools/vcf_to_panel.py`](tools/vcf_to_panel.py) and [`tools/panel_to_alleles.py`](tools/panel_to_alleles.py).

In the panel, `0` means that marker's VCF REF and `1` means its ALT. A diploid individual is represented by two phased rows, one per chromosome copy. **REF/ALT** display uses per-marker variant metadata to show the true bases. The separate **ATGC (2-bit)** display packs each adjacent pair of bits as `00→A`, `01→T`, `10→G`, `11→C`; for an odd number of markers, it pads the final pair with `0`. This is a reversible display encoding, not the biological REF/ALT sequence, and padding does not change the panel or analysis.

Keep the order and divergence updates together because both arrays change in the same marker sweep. The shared interfaces are [the panel loader](c/core/panel.h) and [the matching algorithms](c/core/matching.h).

For changes to either matcher, run `make test` and `make format-check` before merging. The suite compares both matchers against the same expected records. Recheck exact output before recording new benchmark results.

## Data structures by module

| Module | Data structure | What it stores |
| --- | --- | --- |
| Panel loader | `HaplotypePanel` with a contiguous, column-major `uint8_t` array | The row and marker counts and the binary alleles. Each marker occupies a contiguous slice. |
| PBWT order and divergence | Two pairs of reusable `size_t` arrays for the current and next marker | `order[i]` maps a PBWT rank to the original panel row. `divergence[i]` stores the start of that row's common suffix with the previous row for `i > 0`. Swapping buffers keeps the working arrays at `O(M)` space for `M` haplotypes. |
| Exact-match reporting | `PbwtMatch` record and `PbwtMatchSink` callback | The two original row IDs and the `[start, end)` interval. Emit one record at a time to the CLI or benchmark. |
| Brute-force matcher and benchmark | A run-start index for the current pair, a growable array of `PbwtMatch` records for correctness checks, and a scalar count for timed runs | Scan each pair independently. Sort and compare stored intervals on small panels. Count emitted records during performance measurements. |
| Top-K matches | Binary min-heap | Retains up to `K` matches with the weakest candidate at the root. |
| Similarity tree | Distance matrix, merge tree, and open-addressed hash table | Stores average-linkage distances, one node per merge, and representative rows for duplicate haplotypes. |

## Live demo

From the repository root, build and start the interactive program:

```sh
make panel-menu
./build/pbwt
```

For the small, easy-to-explain example, choose **1** (bundled test case), **1** (small panel), then enter **2** for the minimum match length. The menu first displays the selected haplotypes:

```text
Input haplotypes (3 rows x 5 markers):
row 0: 01011
row 1: 01111
row 2: 11001
```

The program pauses here. Press **Enter** at the `GO` prompt to start processing, or type `q` to cancel. The sorted order, matches, and timing comparison do not appear until you press Enter.

After processing all markers, it prints the final PBWT order. The rank is the sorted position; the row number points back to the original input:

```text
Final PBWT order after 5 markers (rank -> original row):
rank 0 -> row 2: 11001
rank 1 -> row 0: 01011
rank 2 -> row 1: 01111
```

This is the PBWT ordering, not a renumbering of the input rows. The menu then prints the matches:

```text
row_a	row_b	start	end
0	1	0	2
0	2	1	3
0	1	3	5
```

Each row reports a pair of haplotypes and a zero-based, half-open marker interval. For example, `0  1  0  2` means haplotypes 0 and 1 match at markers 0 and 1; the match length is `2 - 0 = 2`. The interval `[3, 5)` similarly means markers 3 and 4. A match is maximal when it cannot be extended at either end for that pair.

Finally, the menu times one full match pass with each matcher using the same panel and `L`. PBWT builds the order shown above; brute force scans the row pairs directly and does not reorder the panel. The displayed table includes the number of records and elapsed seconds, but excludes panel loading and output. It is a single run, so small-panel timings can be noisy. In top-`K` mode, this comparison still times the full match search, not just the `K` records printed.

To show the top two matches instead, choose **3** in the main menu, then **1** for the bundled panel, and enter **2** for both the minimum length and `K`. Press Enter at the GO prompt to run the algorithms. For a repeatable, non-interactive demo, run:

```sh
./build/pbwt matches pbwt tests/fixtures/panel.txt 2
./build/pbwt matches pbwt tests/fixtures/panel.txt 2 2
```

### Suggested explanation

> “Each row is a haplotype, and each column is an aligned marker. PBWT processes the markers from left to right, keeping rows ordered by their reversed prefixes. At each marker it stably groups rows by allele, while a divergence array tracks where neighboring rows' shared suffixes begin. The matcher uses that ordering and divergence information to find every maximal shared run of at least the requested length. It reports row IDs and marker intervals; the end coordinate is excluded, so subtracting start from end gives the match length.”

If asked how you checked the result, run the independent pairwise reference on the same panel:

```sh
./build/pbwt matches brute tests/fixtures/panel.txt 2
```

For a step-by-step trace of the sample and source code, continue with the [code walkthrough](docs/code-walkthrough.md). Run `make test` to execute the regression suite.

## Build and run

### Requirements

- A C11-compatible compiler (for example, GCC or Clang) and GNU Make.
- Python 3 to run the fixture and CLI regression tests.
- `clang-format` to run formatting checks.
- GNU `time` is only needed for the peak-memory benchmark example.

From the repository root, run:

```sh
make panel-menu
./build/pbwt
```

Run the program from the repository root so the bundled fixture paths resolve. Choose a local file by entering its path, or pick one of the bundled test panels by number. Enter a positive minimum match length `L`. The interactive flow displays the original haplotypes, waits for Enter at the GO prompt, then prints the final PBWT order, matches, and PBWT-versus-brute timings. Type `q` at the GO prompt to cancel the run.

Choose **3. Find the top K matches** to limit the output. The CLI prints up to `K` matches as TSV, longest first, with ties ordered by `(row_a, row_b, start, end)`. Try bundled case **1** with `L = 2` and `K = 2`.

Use the batch commands for scripts. The match and nearest commands write plain TSV. In `matches`, omit `K` to stream all qualifying records in the selected matcher's emission order. The `nearest` command defaults to `L = 1` and prints the longest match involving the given zero-based row. When lengths tie, it prefers the smaller partner row, then the earlier start. A search with no qualifying matches prints just the TSV header.

```text
./build/pbwt matches pbwt|brute PANEL L [K]
./build/pbwt nearest PANEL ROW [L]
./build/pbwt tree PANEL [START END]
```

```sh
./build/pbwt matches pbwt tests/fixtures/panel.txt 2
./build/pbwt matches brute tests/fixtures/panel.txt 2 2
./build/pbwt nearest tests/fixtures/panel.txt 0 2
./build/pbwt tree tests/fixtures/panel.txt 0 5
```

## Input and match API

- A panel file starts with `M N` for the positive haplotype and marker counts, followed by `M` lines of exactly `N` characters (`0` or `1`). The parser accepts LF and CRLF line endings and allows EOF after the final allele. For haplotype data, each row represents one chromosome copy and the columns are aligned markers in order.
- The CLI reads this normalized binary text format and reports numeric row and marker indices. If you prepare a panel from VCF, perform the conversion separately and keep any sample and position mappings as companion files.
- `panel_load(&panel, path)` validates the file and loads the alleles in column-major order. Read an allele with `panel.alleles[site * panel.row_count + row]`. After a successful load, the caller releases the buffer with `free(panel.alleles)`.
- `pbwt_find_matches()` and `brute_force_find_matches()` take the same panel, positive minimum length `L`, and callback. Each emits every pair's maximal exact match of at least `L` markers once, with `row_a < row_b` and a zero-based, half-open interval `[start, end)`. A maximal run stops at a mismatch or panel boundary. Length is `end - start`. The CLI TSV uses `row_a`, `row_b`, `start`, and `end`, with the length directly recoverable from those columns.
- At prefix end `k`, the PBWT **divergence array** stores the start `d[i]` of the longest common suffix for adjacent rows in PBWT order. The suffix length is `k - d[i]`. The matching module uses the order and divergence updates to report all qualifying pairwise runs, including runs ending at the final marker. [Durbin's PBWT paper](https://doi.org/10.1093/bioinformatics/btu014)

```text
3 5
01011
01111
11001
```

With `L = 2`, the expected records are `(0, 1, 0, 2)`, `(0, 1, 3, 5)`, and `(0, 2, 1, 3)`. All three matches are two markers long. Both files live in `tests/fixtures/`.

After processing the first three markers (`k = 3`), the expected order is `[0, 2, 1]`. The two adjacent divergence entries are `d[1] = 1` and `d[2] = 3`. Rows `0` and `2` share the suffix `10`, and rows `2` and `1` share an empty suffix.

Run `make test` to check PBWT order and divergence after each marker, compare C PBWT matches with the independent brute-force matcher, and check against Python references and saved traces. The suite covers 5,050 exhaustive panels with 19,800 match thresholds, 256 seeded panels, 85 named matching cases, and 22 malformed panels. The [testing procedure](tests/testing-procedure.txt) describes the suite and how to reproduce a single case.

## Mandatory benchmark

First compare sorted match records on the same panel at the same `L`. Then time each matcher in a separate process using a counting callback. Timing includes PBWT construction and match reporting and excludes file loading, sorting, and TSV output. GNU `time` measures peak memory for the whole process. See the [measured results](report/benchmark.txt) for all three scaling panels.

```sh
make benchmark sample-gen
./build/benchmark check tests/fixtures/panel-64x512.txt 16
/usr/bin/time -f 'peak_rss_kib=%M' ./build/benchmark pbwt tests/fixtures/panel-64x512.txt 16
/usr/bin/time -f 'peak_rss_kib=%M' ./build/benchmark brute tests/fixtures/panel-64x512.txt 16
```

## RVCE CSE coursework extensions

These ideas map to RVCE CSE’s published **2022 Scheme** for Semesters III and IV. Data Structures and Applications (`IS233AI`) covers the structures and their C/lab applications. Design and Analysis of Algorithms (`CD343AI`) covers sorting, graph search, string search, dynamic programming, and greedy algorithms. [Official second-year CSE syllabus, printed pp. 10–11 and 36–38](https://rvce.edu.in/sites/default/files/5.%20CS%20II%20YEAR%202022%20SCHEME%20%26%20SYLLABUS%2029%20NOV%202024_compressed.pdf)

**Implemented extension: top `K` matches with a binary min-heap.** Both matchers use the same heap and tie-breaker. The test suite compares the heap output with the first `K` records of the sorted reference output. The additional ideas below are optional exercises.

| Coursework topic | Where it fits in this project | Source to learn from |
| --- | --- | --- |
| **Binary heap and priority queue** · IS233AI IV | Keep the longest `K` emitted matches in a bounded min-heap. For `R` emitted records, selection uses `O(R log(K + 1))` time and `O(K)` extra space. | [Open Data Structures, ch. 10](https://opendatastructures.org/ods-cpp/10_Heaps.html) |
| **Counting sort and stable partition** · CD343AI III | In the core PBWT step, group haplotype row IDs by the current `0` or `1` allele while preserving their previous order within each group. Trace one marker and compare with sorting reversed prefixes directly. | [MIT 6.006, lecture 7](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/pages/lecture-notes/) · [Durbin, Algorithm 2](https://pmc.ncbi.nlm.nih.gov/articles/PMC3998136/) |
| **Dynamic arrays, recursion, and merge sort** · IS233AI I–II, CD343AI II | The correctness checker grows a match array and sorts it by `(row_a, row_b, start, end)` with C library `qsort()`. A custom recursive merge sort is an optional exercise. | [Open Data Structures, ch. 2](https://opendatastructures.org/ods-cpp/2_Array_Based_Lists.html) · [MIT 6.006, lecture 3](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/pages/lecture-notes/) |
| **Hash table and collision resolution** · IS233AI V | Map `(sample_id, haplotype_copy)` to a row so users can query by sample name. Test duplicate keys and collisions, and compare lookup with a linear scan of the metadata. | [Open Data Structures, ch. 5](https://opendatastructures.org/ods-cpp/5_Hash_Tables.html) · [MIT 6.006, lectures 8–10](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/pages/lecture-notes/) |
| **Adjacency lists, linked lists, stacks, and queues** · IS233AI I–III/V, CD343AI II | Build a small undirected similarity graph with one vertex per haplotype and an edge for each pair with a qualifying match in one window. Store neighbors in linked adjacency lists. Use a stack for iterative DFS or a circular queue for BFS to find connected components. | [Array stacks and queues](https://opendatastructures.org/ods-cpp/2_Array_Based_Lists.html) · [Linked lists](https://opendatastructures.org/ods-cpp/3_Linked_Lists.html) · [Graph traversals](https://opendatastructures.org/ods-cpp/12_Graphs.html) |
| **Greedy algorithms and Prim’s algorithm** · CD343AI IV | Weight each similarity-graph edge by `1 - longest_match / window_length`. Run Prim’s algorithm per connected component to draw a minimum spanning forest. The edges summarize similarity in that window. | [MIT 6.046J, lecture 12](https://live.ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2015/pages/lecture-notes/) |
| **Binary search and AVL trees** · IS233AI I/V | Use binary search on sorted marker positions to map a genomic window to panel columns. As a separate exercise, index incrementally added match records in an AVL tree by start marker and report matches **starting** in a requested range. | [MIT 6.006, lectures 5–6](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/pages/lecture-notes/) · [MIT 6.046J, 1D range searching](https://ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2015/fc870caae0e6812787bb5d50ea4d5e24_MIT6_046JS15_lec09.pdf) |
| **Binary trie** · IS233AI V | For one fixed start marker, index short binary haplotype prefixes in a two-child trie. Return the matching row IDs for a user-supplied prefix and compare with scanning the same window. | [Princeton Algorithms, §5.2](https://algs4.cs.princeton.edu/52trie/) |
| **Naive substring search and Boyer–Moore** · CD343AI III | Add a separate motif search over one unaligned binary string. Compare naive search with Boyer–Moore on the same pattern. The motif may start at any offset, while the graded PBWT matcher compares aligned markers. | [Princeton Algorithms, §5.3](https://algs4.cs.princeton.edu/53substring/) |
| **Dynamic programming** · CD343AI IV | Find the longest common substring for two short windows at arbitrary relative offsets. Use two rolling DP rows and check against exhaustive search on tiny inputs. | [MIT 6.047, lecture 2](https://ocw.mit.edu/courses/6-047-computational-biology-fall-2015/2eddab6441d8092607e1259aafceb280_MIT6_047F15_Lecture02.pdf) |
| **Greedy coding and Huffman trees** · CD343AI IV | Encode the run lengths from PBWT-ordered columns with a Huffman code. Verify round-trip decoding and compare output sizes, including codebook overhead, with plain run-length encoding. | [Princeton Algorithms, §5.5](https://algs4.cs.princeton.edu/50strings/) · [Durbin’s PBWT paper](https://pmc.ncbi.nlm.nih.gov/articles/PMC3998136/) |

**Beyond the listed syllabus: segment-tree queries.** At one fixed marker boundary `k`, build an inverse row-to-rank array and a range-maximum segment tree over the divergence array. For two distinct rows at ranks `p < q`, the shared suffix length is `k - max(d[p+1..q])`, with both ends of the maximum range included. Benchmark repeated queries at the same boundary against a linear scan of that range. Building the tree costs `O(M)` and each query costs `O(log M)`. [Durbin, §2.1](https://pmc.ncbi.nlm.nih.gov/articles/PMC3998136/) · [Competitive Programmer’s Handbook, ch. 9](https://cses.fi/book/book.pdf)

## Similarity-tree demo

The `tree` command renders an average-linkage dendrogram directly in the terminal. It runs PBWT with `L = 1` and takes the longest exact run for each pair in the selected window. The distance is `1 - longest_run / window_length`, with a run length of zero for pairs without a match. Each merge is labeled with its distance and each leaf with its original row ID. Window bounds use zero-based marker indices and the half-open interval `[START, END)`. Omit both bounds to use all markers. Clustering takes `O(M³)` time and `O(M²)` space, so use a small panel for the demo.

## Formatting

Use `make format` to apply the repository's clang-format settings and `make format-check` to detect drift before merging. Both use four-space indentation and a 100-column limit. If your executable has a versioned name, run `make format-check CLANG_FORMAT=clang-format-18`. [ClangFormat documentation](https://clang.llvm.org/docs/ClangFormat.html)

## Datasets

- The bundled fixtures and the reported scaling benchmarks use synthetic data. Use `./build/sample-gen ROWS MARKERS SEED` to write a repeatable panel to standard output. The scaling report uses seed `2014`.
- The [64 × 512 synthetic panel](tests/fixtures/panel-64x512.txt) has 3,150 pairwise maximal exact matches at `L = 16`, including 155 that end at the final marker. It was generated with Python's `random.Random(2014)` by drawing eight independent binary templates and, for each row, choosing a template for each 64-marker block and flipping each copied bit with probability 0.02.
- An optional real-data extension is to prepare a small autosomal interval from the 1000 Genomes high-coverage phased GRCh38 VCFs. Record the sample list, marker interval, reference build, release, and filters with the converted panel. [1000 Genomes high-coverage panel](https://pmc.ncbi.nlm.nih.gov/articles/PMC9439720/)
- For that external conversion, keep biallelic SNVs with complete, phased diploid calls for all selected samples. Split each `GT` into two rows in VCF allele order (`0` = REF, `1` = ALT). When the release provides phase-block boundaries, preserve them across the selected samples and run each shared block independently. [IGSR phasing guide](https://internationalgenome.org/faq/are-the-variant-calls-in-igsr-phased/)

## Appendix: References and credits

### Algorithms and coursework

- **Richard Durbin (2014).** *Efficient haplotype matching and storage using the positional Burrows–Wheeler transform (PBWT).* Bioinformatics, 30(9), 1266–1272. Algorithm 2 is the basis for the order and divergence update. Algorithm 3 informs long-match reporting and the tests for matches that end when the next alleles differ. [Paper](https://doi.org/10.1093/bioinformatics/btu014)
- **Durbin’s PBWT reference implementation.** The reference C code illustrates how to recover a match start from the maximum divergence between two nonadjacent ranks. This informed the `range-max` regression case. [Reference repository](https://github.com/richarddurbin/pbwt) · [Matching code](https://github.com/richarddurbin/pbwt/blob/50fd6be991a74b76b6868f4ed577cd14f657031c/pbwtMatch.c#L85-L113)
- **Data structures and clustering.** Pat Morin’s *Open Data Structures* explains the array-based binary heap used for top-`K` selection. The SciPy documentation describes average linkage (UPGMA), which the tree demo implements in C. [Open Data Structures, Chapter 10](https://opendatastructures.org/ods-cpp/10_Heaps.html) · [SciPy average linkage](https://docs.scipy.org/doc/scipy/reference/generated/scipy.cluster.hierarchy.average.html)
- **Course context.** The project brief defines the deliverables. RVCE’s Semester III Data Structures and Applications syllabus provides the coursework context for heaps, priority queues, and dynamic allocation. [Project brief](pbwt-project-brief%20%281%29.pdf) · [RVCE 2022 Scheme, IS233AI, pp. 10–11](https://oldback.rvce.edu.in/sites/default/files/6.CD%20II%20YEAR%202022%20SCHEME%20%26%20SYLLABUS%2029%20NOV%202024_compressed.pdf)

### Test case and benchmark provenance

- **PBWT edge cases.** Naseri, Zhi, and Zhang (2019) discuss duplicate rows, the last PBWT block, and matches reaching the final marker. Section 3.3 of the 2025 preprint by Tang, Sanaullah, Zhi, and Zhang describes the inclusive length cutoff and reporting across next-allele groups. [Multi-allelic PBWT paper](https://doi.org/10.1186/s12859-019-2821-6) · [Haplotype-based Parallel PBWT](https://pmc.ncbi.nlm.nih.gov/articles/PMC11838561/)
- **Malformed input cases.** The VCF genotype conventions informed tests for missing alleles, additional alternate alleles, and phased and unphased genotype strings appearing in the normalized binary input. [VCF 4.5 specification, §1.6.2](https://samtools.github.io/hts-specs/VCFv4.5.pdf) · [Malformed fixture inputs](tests/fixtures/edge/invalid-panels.tsv)
- **Project test data.** The small panels were written for this project, and the bundled `64 × 512` panel was generated with Python’s `random.Random(2014)`. The Python checks validate the expected records by scanning each pair directly and independently recomputing PBWT order by sorting reversed prefixes. The scaling measurements use synthetic panels from the project’s C generator. [Fixture guide](tests/fixtures/edge/README.md) · [Python reference checks](tests/check_fixtures.py) · [Benchmark generator](c/cli/sample_gen.c) · [Benchmark report](report/benchmark.txt)

### Credits

- **Project team.** Tejaswi B Teggihalli and Tanush.
- **AI assistance.** OpenAI Codex assisted with implementation, debugging, test development, and documentation.
- **Repository license.** See the [MIT License](LICENSE).
