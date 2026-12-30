# C backend guide

The backend is plain C and uses the C standard library. It does not need a
third-party C package. The tiny JSON reader in `c/api/studio_json.c` exists so
the API can exchange requests and responses without adding a dependency.

The C code has three clear layers: `c/core/` contains the reusable algorithms,
`c/cli/` contains terminal programs that call those functions, and `c/api/`
contains the JSON wrapper used by the website. The Node server and browser
frontend wrap the API from outside the C program.

## Follow one request

![PBWT Studio block diagram](images/pbwt-architecture.svg)

The quickest way to understand a request is to follow these files in order:

1. `c/api/studio_api.c` reads one JSON request and chooses an action by its
   `action` field.
2. `c/api/studio_handler_*.c` validates the action's inputs, calls shared helpers,
   runs an algorithm, and writes a JSON response.
3. `c/api/studio_api_common.c` contains panel loading, shared output helpers,
   simple deterministic panel generation, and timing utilities.
4. `c/api/studio_json.c` reads the fields each handler needs and writes escaped
   JSON strings and errors.
5. `c/core/panel.c` loads the input. `c/core/matching.c` contains both match
   algorithms: PBWT and the direct brute-force reference.

The handler files are intentionally small entry points. Shared parsing and
output live in `studio_api_common.*`; the algorithm files do not know about
HTTP or browser requests.

## Learn the data structures through the code

| File | Main idea | A useful first thing to trace |
| --- | --- | --- |
| `c/core/panel.c` | Flat, column-major array | Find `alleles[site * rows + row]` when a marker is read. |
| `c/core/matching.c` | PBWT update, PBWT matching, and brute-force matching | Start at `pbwt_step()`, then follow `pbwt_find_matches()`; compare with `brute_force_find_matches()`. |
| `c/core/top_k.c` | Fixed-size binary min-heap | The root is the weakest retained match; a better match replaces it. |
| `c/core/tree.c` | Pair-distance matrix, average-linkage clustering, CSR graph, hash table | Follow one merge from active cluster ids to its new node id. |

`c/core/` holds the public data types and implementations. Terminal entry
points live in `c/cli/`; the JSON process wrapper lives in `c/api/`. Buffer
ownership is documented at the declarations:
when a function allocates output for the caller, its matching cleanup function
is named there as well.

Core dependencies point one way: `matching.c` reads `HaplotypePanel`, top-K
ranking accepts any `PbwtMatcher` callback, and tree construction uses the
PBWT matcher. Timing stays in the CLI, benchmark, or API caller so the same
algorithm can be timed in different contexts without embedding a clock in it.

## Build the C programs

```sh
make studio-api       # JSON API executable
make panel-menu       # interactive command-line program
make benchmark        # PBWT and brute-force comparison program
make sample-gen       # small synthetic panel generator
```

The build uses the system C compiler and the standard library. `make test` is
available for the project regression checks when you want to run them.
