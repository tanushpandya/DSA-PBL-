# PBWT Studio codebase map

This page describes the maintained application path from the browser to the C algorithms. C is grouped into a reusable core, terminal wrappers, and the JSON API wrapper; the Node server and frontend sit outside those layers. The diagram is also available as an SVG at [`docs/images/pbwt-architecture.svg`](images/pbwt-architecture.svg).

![PBWT Studio block diagram](images/pbwt-architecture.svg)

## Execution flow

### Start the application

1. `launch.sh` builds the C JSON executable with `make studio-api` and builds the frontend with `npm --prefix frontend run build` when needed.
2. `server/server.mjs` starts the Node HTTP server. `server/config.mjs` defines the workspace paths and fixture catalog.
3. The browser loads `frontend/src/App.tsx`. App requests the fixture list and the default small panel.
4. `frontend/src/pages/SingleWorkspace.tsx` owns the dataset, query, timing, and tree controls. It delegates panel metadata conversion to `frontend/src/utils/panelMetadata.ts` and dendrogram drawing to `frontend/src/components/SimilarityDendrogram.tsx`.

### Run a haplotype search

1. The user selects a dataset and row, then presses **Run PBWT + brute force**.
2. `frontend/src/api.ts` sends two `/api/matches` requests: one asks for PBWT, the other for the independent brute-force matcher.
3. `server/server.mjs` maps the route to a C action. `server/http_utils.mjs` reads JSON, and `server/c_backend.mjs` starts `build/pbwt-studio-api` with the request on stdin.
4. `c/api/studio_api.c` reads the action and dispatches to `c/api/studio_handler_matches.c`.
5. `c/api/studio_api_common.c` loads and validates the panel. `c/core/matching.c` contains PBWT and brute-force matching; the handler measures each run around the matcher call.
6. The C handler returns JSON containing matches and measured algorithm time. The browser displays both values and computes `(brute_ms - pbwt_ms) / brute_ms × 100` as the PBWT runtime reduction. Negative values mean PBWT took longer for that run.

### Build a similarity tree

1. The browser sends the full marker window and up to 64 input rows to `/api/tree`. When a panel is larger than 64 rows, the workspace chooses an evenly spaced row sample and reports that subset in the UI.
2. `c/api/studio_handler_tree.c` parses the action and calls `c/core/tree.c`.
3. `c/core/tree.c` builds pairwise distances from longest shared runs, performs average-linkage clustering, and returns `TreeNode` records. It also returns a CSR adjacency list and an open-addressed duplicate-row index.
4. `SimilarityDendrogram.tsx` renders the merge nodes as SVG. Selecting a node updates its details; **Download SVG** exports the visible tree.

## Module responsibilities

| Area | Files | Responsibility |
| --- | --- | --- |
| Browser entry | `frontend/src/App.tsx`, `frontend/src/main.tsx` | Load initial fixture state and mount the single workspace. |
| Workspace | `frontend/src/pages/SingleWorkspace.tsx` | Coordinate dataset selection, row/site ordering, requests, results, and tree selection. |
| Frontend helpers | `frontend/src/api.ts`, `frontend/src/types.ts`, `frontend/src/utils/panelMetadata.ts` | Typed network calls, response contracts, and reversible metadata parsing. |
| Tree display | `frontend/src/components/SimilarityDendrogram.tsx` | Render and navigate the returned tree records. |
| HTTP server | `server/server.mjs`, `server/config.mjs`, `server/http_utils.mjs` | Routes, fixture access, static files, configuration, and JSON requests. |
| C process boundary | `server/c_backend.mjs` | Start the C executable, enforce timeout/abort handling, and decode its JSON. |
| Inspector catalog | `server/inspector.mjs` | Read C declarations for the optional source inspector API and historical report data. |
| Terminal wrappers | `c/cli/pbwt_cli.c`, `c/cli/benchmark.c`, `c/cli/sample_gen.c` | Parse terminal input, call core functions, and print command-line output. |
| API dispatch | `c/api/studio_api.c`, `c/api/studio_handlers.h` | Read one request and dispatch by action name. |
| API handlers | `c/api/studio_handler_dataset.c`, `c/api/studio_handler_trace.c`, `c/api/studio_handler_matches.c`, `c/api/studio_handler_ranking.c`, `c/api/studio_handler_tree.c`, `c/api/studio_handler_benchmark.c` | Validate/generate panels and handle each analysis endpoint. |
| Shared API code | `c/api/studio_api_common.c`, `c/api/studio_api_common.h`, `c/api/studio_json.c`, `c/api/studio_json.h` | JSON field extraction, panel loading, shared output, and timing helpers. |
| Core algorithms | `c/core/panel.c`, `c/core/matching.c`, `c/core/top_k.c`, `c/core/tree.c` | Panel storage, PBWT and brute-force matching, heap ranking, and similarity tree. |
| Genotype conversion | `tools/vcf_to_panel.py`, `tools/panel_to_alleles.py`, `data/` | Convert phased biallelic VCF records into panel rows and translate them back with metadata. |

## Data shape

The panel file begins with `M N`, followed by `M` rows of `N` binary alleles. C stores those alleles in column-major order at `alleles[site * row_count + row]`, so each PBWT marker read is contiguous. For the bundled 1000 Genomes panel, each `0` is that marker’s REF and `1` is ALT; `*.variants.tsv` preserves the actual nucleotide and coordinate for display or translation.

## Main build targets

```sh
make studio-api       # C API executable
make panel-menu       # interactive C command line
make benchmark        # C benchmark executable
npm --prefix frontend run build
node server/server.mjs
```

`make test` remains the project’s regression suite. The structure changes in this pass were checked with the C build, frontend build, Node syntax checks, and a live fixture API request.
