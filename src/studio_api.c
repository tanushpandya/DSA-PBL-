#define _POSIX_C_SOURCE 200809L

#include "brute_force.h"
#include "panel.h"
#include "pbwt.h"
#include "pbwt_internal.h"
#include "studio_json.h"
#include "top_k.h"
#include "tree.h"

#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

enum {
    MAX_STDIN_BYTES = 64u * 1024u * 1024u,
    MAX_ALLELES_JSON = 131072u,
    MAX_TEXT_JSON = 524288u,
    MAX_TRACE_ROWS = 128u,
    MAX_TRACE_WINDOW = 64u,
    MAX_TREE_ROWS = 64u,
    MAX_EXACT_VERIFY_MATCHES = 100000u
};

static uint32_t lcg_next(uint32_t *state) {
    *state = UINT32_C(1664525) * *state + UINT32_C(1013904223);
    return *state >> 8;
}

static double monotonic_ms(struct timespec a, struct timespec b) {
    return ((double)(b.tv_sec - a.tv_sec) * 1000.0) +
           ((double)(b.tv_nsec - a.tv_nsec) / 1000000.0);
}

static int compare_doubles(const void *a, const void *b) {
    double da = *(const double *)a;
    double db = *(const double *)b;
    return (da > db) - (da < db);
}

static int compare_matches(const void *left, const void *right) {
    const PbwtMatch *a = left;
    const PbwtMatch *b = right;
    if (a->row_a != b->row_a) return a->row_a < b->row_a ? -1 : 1;
    if (a->row_b != b->row_b) return a->row_b < b->row_b ? -1 : 1;
    if (a->start != b->start) return a->start < b->start ? -1 : 1;
    return (a->end > b->end) - (a->end < b->end);
}

static PbwtStatus generate_panel_in_memory(size_t rows, size_t sites, uint32_t seed,
                                           size_t ancestors_count, size_t mutation_pct,
                                           HaplotypePanel *out_panel) {
    if (rows == 0 || sites == 0 || ancestors_count == 0 || ancestors_count > 64 ||
        mutation_pct > 100 || sites > SIZE_MAX / ancestors_count || rows > SIZE_MAX / sites) {
        return PBWT_INVALID_INPUT;
    }

    uint8_t *ancestors = malloc(ancestors_count * sites);
    uint8_t *alleles = malloc(rows * sites);
    if (ancestors == NULL || alleles == NULL) {
        free(ancestors);
        free(alleles);
        return PBWT_OUT_OF_MEMORY;
    }

    uint32_t state = seed;
    for (size_t i = 0; i < ancestors_count * sites; i++) {
        ancestors[i] = (uint8_t)(lcg_next(&state) % 2);
    }

    const size_t block_size = 64;
    for (size_t row = 0; row < rows; row++) {
        size_t ancestor = 0;
        for (size_t site = 0; site < sites; site++) {
            if (site % block_size == 0) {
                ancestor = (size_t)(lcg_next(&state) % ancestors_count);
            }
            uint8_t bit = ancestors[ancestor * sites + site];
            if ((size_t)(lcg_next(&state) % 100) < mutation_pct) {
                bit ^= 1;
            }
            alleles[site * rows + row] = bit;
        }
    }

    free(ancestors);
    out_panel->row_count = rows;
    out_panel->site_count = sites;
    out_panel->alleles = alleles;
    return PBWT_OK;
}

static bool load_request_panel(const char *json, size_t len, HaplotypePanel *panel,
                               const char **err_msg) {
    char *panel_text = NULL;
    size_t panel_len = 0;
    if (!studio_json_get_string(json, len, "panelText", &panel_text, &panel_len)) {
        *err_msg = "Missing or invalid 'panelText' string.";
        return false;
    }
    PbwtStatus status = panel_load_buffer(panel, panel_text, panel_len);
    free(panel_text);
    if (status != PBWT_OK) {
        *err_msg = status == PBWT_OUT_OF_MEMORY
                       ? "Out of memory loading panel."
                       : "Invalid panel format: expected 'M N' header followed by M binary rows of length N.";
        return false;
    }
    return true;
}

static void write_alleles_array(FILE *out, const HaplotypePanel *panel) {
    size_t total = panel->row_count * panel->site_count;
    fputc('[', out);
    for (size_t i = 0; i < total; i++) {
        if (i > 0) fputc(',', out);
        fprintf(out, "%u", (unsigned)panel->alleles[i]);
    }
    fputc(']', out);
}

static void write_match_obj(FILE *out, const PbwtMatch *m) {
    fprintf(out, "{\"rowA\":%zu,\"rowB\":%zu,\"start\":%zu,\"end\":%zu,\"length\":%zu}",
            m->row_a, m->row_b, m->start, m->end, m->end - m->start);
}

static void write_size_array(FILE *out, const size_t *arr, size_t count) {
    fputc('[', out);
    for (size_t i = 0; i < count; i++) {
        if (i > 0) fputc(',', out);
        fprintf(out, "%zu", arr[i]);
    }
    fputc(']', out);
}

/* -------------------------------------------------------------------------
 * Action: validate
 * ------------------------------------------------------------------------- */
static int handle_validate(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    const char *err = NULL;
    if (!load_request_panel(json, len, &panel, &err)) {
        studio_json_write_error(stdout, err);
        return 0;
    }

    size_t total = panel.row_count * panel.site_count;
    bool include_alleles = total <= MAX_ALLELES_JSON;
    printf("{\"ok\":true,\"rowCount\":%zu,\"siteCount\":%zu,\"totalCells\":%zu,"
           "\"allelesIncluded\":%s",
           panel.row_count, panel.site_count, total, include_alleles ? "true" : "false");
    if (include_alleles) {
        fputs(",\"alleles\":", stdout);
        write_alleles_array(stdout, &panel);
    }
    fputs("}\n", stdout);
    free(panel.alleles);
    return 0;
}

/* -------------------------------------------------------------------------
 * Action: generate
 * ------------------------------------------------------------------------- */
static int handle_generate(const char *json, size_t len) {
    size_t rows = 0, sites = 0, seed = 2014, ancestors = 8, mut_pct = 2;
    if (!studio_json_get_size(json, len, "rows", 0, true, &rows) ||
        !studio_json_get_size(json, len, "sites", 0, true, &sites) ||
        !studio_json_get_size(json, len, "seed", 2014, false, &seed) ||
        !studio_json_get_size(json, len, "ancestors", 8, false, &ancestors) ||
        !studio_json_get_size(json, len, "mutationPercent", 2, false, &mut_pct)) {
        studio_json_write_error(stdout, "Invalid numeric parameters for synthetic generator.");
        return 0;
    }
    if (rows == 0 || sites == 0 || rows > 100000 || sites > 10000 ||
        rows > 5000000 / sites || seed > UINT32_MAX || ancestors == 0 || ancestors > 64 ||
        mut_pct > 100) {
        studio_json_write_error(
            stdout,
            "Generator limits exceeded (rows 1..100000, sites 1..10000, cells <= 5M, ancestors 1..64, mutationPercent 0..100).");
        return 0;
    }

    HaplotypePanel panel = {0};
    PbwtStatus status =
        generate_panel_in_memory(rows, sites, (uint32_t)seed, ancestors, mut_pct, &panel);
    if (status != PBWT_OK) {
        studio_json_write_error(stdout, "Synthetic panel generation failed.");
        return 0;
    }

    size_t total = rows * sites;
    bool include_alleles = total <= MAX_ALLELES_JSON;
    bool include_text = total <= MAX_TEXT_JSON;

    printf("{\"ok\":true,\"rowCount\":%zu,\"siteCount\":%zu,\"seed\":%zu,"
           "\"ancestors\":%zu,\"mutationPercent\":%zu,"
           "\"allelesIncluded\":%s,\"panelTextIncluded\":%s",
           rows, sites, seed, ancestors, mut_pct,
           include_alleles ? "true" : "false", include_text ? "true" : "false");

    if (include_alleles) {
        fputs(",\"alleles\":", stdout);
        write_alleles_array(stdout, &panel);
    }
    if (include_text) {
        fputs(",\"panelText\":\"", stdout);
        fprintf(stdout, "%zu %zu\\n", rows, sites);
        for (size_t r = 0; r < rows; r++) {
            for (size_t s = 0; s < sites; s++) {
                fputc('0' + panel.alleles[s * rows + r], stdout);
            }
            fputs("\\n", stdout);
        }
        fputc('"', stdout);
    }
    fputs("}\n", stdout);
    free(panel.alleles);
    return 0;
}

/* -------------------------------------------------------------------------
 * Action: pbwt_trace
 * ------------------------------------------------------------------------- */
typedef struct {
    PbwtStepEvent *items;
    size_t count;
    size_t cap;
} StepEventBuf;

static void record_step_event(const PbwtStepEvent *ev, void *ctx) {
    StepEventBuf *buf = ctx;
    if (buf->count < buf->cap) {
        buf->items[buf->count++] = *ev;
    }
}

static int handle_pbwt_trace(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    const char *err = NULL;
    if (!load_request_panel(json, len, &panel, &err)) {
        studio_json_write_error(stdout, err);
        return 0;
    }

    size_t rows = panel.row_count;
    size_t sites = panel.site_count;
    if (rows > MAX_TRACE_ROWS) {
        free(panel.alleles);
        studio_json_write_error(
            stdout,
            "Step-by-step PBWT animation is limited to M <= 128 haplotypes to avoid huge browser trace payloads. Use Match Explorer or Benchmarks for larger panels.");
        return 0;
    }

    size_t w_start = 0;
    size_t default_end = sites <= MAX_TRACE_WINDOW ? sites : MAX_TRACE_WINDOW;
    size_t w_end = default_end;
    if (!studio_json_get_size(json, len, "windowStart", 0, false, &w_start) ||
        !studio_json_get_size(json, len, "windowEnd", default_end, false, &w_end) ||
        w_start >= w_end || w_end > sites || (w_end - w_start) > MAX_TRACE_WINDOW) {
        free(panel.alleles);
        studio_json_write_error(
            stdout,
            "Invalid trace marker window: require 0 <= windowStart < windowEnd <= siteCount and window length <= 64.");
        return 0;
    }

    size_t *work = malloc(4 * rows * sizeof *work);
    PbwtStepEvent *ev_items = malloc(rows * sizeof *ev_items);
    if (work == NULL || ev_items == NULL) {
        free(work);
        free(ev_items);
        free(panel.alleles);
        studio_json_write_error(stdout, "Out of memory allocating PBWT trace buffers.");
        return 0;
    }

    PbwtColumn current = {work, work + rows};
    PbwtColumn next = {work + 2 * rows, work + 3 * rows};
    for (size_t r = 0; r < rows; r++) {
        current.order[r] = r;
        current.divergence[r] = 0;
    }

    printf("{\"ok\":true,\"rowCount\":%zu,\"siteCount\":%zu,\"windowStart\":%zu,\"windowEnd\":%zu,"
           "\"sizeOfSizeT\":%zu,\"bufferCount\":4,\"bytesPerArray\":%zu,\"totalAuxiliaryBytes\":%zu",
           rows, sites, w_start, w_end, sizeof(size_t), rows * sizeof(size_t),
           4 * rows * sizeof(size_t));

    /* Advance silently up to windowStart so initialOrder/initialDivergence are exact */
    for (size_t site = 0; site < w_start; site++) {
        pbwt_step(panel.alleles + site * rows, rows, site, current, next);
        PbwtColumn prev = current;
        current = next;
        next = prev;
    }

    fputs(",\"initialOrder\":", stdout);
    write_size_array(stdout, current.order, rows);
    fputs(",\"initialDivergence\":", stdout);
    write_size_array(stdout, current.divergence, rows);

    fputs(",\"frames\":[", stdout);
    for (size_t site = w_start; site < w_end; site++) {
        if (site > w_start) fputc(',', stdout);
        const uint8_t *col = panel.alleles + site * rows;

        StepEventBuf ev_buf = {ev_items, 0, rows};
        fputs("{\"site\":", stdout);
        fprintf(stdout, "%zu,\"prefixEnd\":%zu", site, site + 1);

        fputs(",\"columnAlleles\":[", stdout);
        for (size_t r = 0; r < rows; r++) {
            if (r > 0) fputc(',', stdout);
            fprintf(stdout, "%u", (unsigned)col[r]);
        }
        fputc(']', stdout);

        fputs(",\"orderBefore\":", stdout);
        write_size_array(stdout, current.order, rows);
        fputs(",\"divBefore\":", stdout);
        write_size_array(stdout, current.divergence, rows);

        pbwt_step_traced(col, rows, site, current, next, record_step_event, &ev_buf);

        /* Extract zero and one partitions in PBWT order */
        fputs(",\"zeroPartition\":[", stdout);
        bool first_z = true;
        for (size_t rank = 0; rank < rows; rank++) {
            size_t row = current.order[rank];
            if (col[row] == 0) {
                if (!first_z) fputc(',', stdout);
                fprintf(stdout, "%zu", row);
                first_z = false;
            }
        }
        fputs("],\"onePartition\":[", stdout);
        bool first_o = true;
        for (size_t rank = 0; rank < rows; rank++) {
            size_t row = current.order[rank];
            if (col[row] == 1) {
                if (!first_o) fputc(',', stdout);
                fprintf(stdout, "%zu", row);
                first_o = false;
            }
        }
        fputc(']', stdout);

        fputs(",\"orderAfter\":", stdout);
        write_size_array(stdout, next.order, rows);
        fputs(",\"divAfter\":", stdout);
        write_size_array(stdout, next.divergence, rows);

        fputs(",\"events\":[", stdout);
        for (size_t i = 0; i < ev_buf.count; i++) {
            const PbwtStepEvent *e = &ev_buf.items[i];
            if (i > 0) fputc(',', stdout);
            fprintf(stdout,
                    "{\"rank\":%zu,\"row\":%zu,\"oldDivergence\":%zu,\"allele\":%u,"
                    "\"targetRank\":%zu,\"newDivergence\":%zu,\"runningP\":%zu,\"runningQ\":%zu}",
                    e->rank, e->row, e->old_divergence, (unsigned)e->allele, e->target_rank,
                    e->new_divergence, e->running_p, e->running_q);
        }
        fputs("]}", stdout);

        PbwtColumn prev = current;
        current = next;
        next = prev;
    }
    fputs("]", stdout);

    /* Finish remaining columns if w_end < sites to get true final order/div */
    for (size_t site = w_end; site < sites; site++) {
        pbwt_step(panel.alleles + site * rows, rows, site, current, next);
        PbwtColumn prev = current;
        current = next;
        next = prev;
    }
    fputs(",\"finalOrder\":", stdout);
    write_size_array(stdout, current.order, rows);
    fputs(",\"finalDivergence\":", stdout);
    write_size_array(stdout, current.divergence, rows);
    fputs("}\n", stdout);

    free(work);
    free(ev_items);
    free(panel.alleles);
    return 0;
}

/* -------------------------------------------------------------------------
 * Action: matches
 * ------------------------------------------------------------------------- */
typedef struct {
    bool has_row_filter;
    size_t row_filter;
    bool has_pair_filter;
    size_t pair_a;
    size_t pair_b;
    size_t offset;
    size_t limit;
    size_t total_unfiltered;
    size_t total_filtered;
    PbwtMatch *items;
    size_t item_count;
    PbwtMatch stream_sample[25];
    size_t stream_sample_count;
    bool oom;
} MatchQueryCtx;

static bool matches_sink(const PbwtMatch *m, void *context) {
    MatchQueryCtx *ctx = context;
    ctx->total_unfiltered++;

    if (ctx->stream_sample_count < 25) {
        ctx->stream_sample[ctx->stream_sample_count++] = *m;
    }

    if (ctx->has_row_filter && m->row_a != ctx->row_filter && m->row_b != ctx->row_filter) {
        return true;
    }
    if (ctx->has_pair_filter) {
        size_t pa = ctx->pair_a < ctx->pair_b ? ctx->pair_a : ctx->pair_b;
        size_t pb = ctx->pair_a < ctx->pair_b ? ctx->pair_b : ctx->pair_a;
        if (m->row_a != pa || m->row_b != pb) {
            return true;
        }
    }

    size_t idx = ctx->total_filtered++;
    if (idx >= ctx->offset && ctx->item_count < ctx->limit) {
        ctx->items[ctx->item_count++] = *m;
    }
    return true;
}

static int handle_matches(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    const char *err = NULL;
    if (!load_request_panel(json, len, &panel, &err)) {
        studio_json_write_error(stdout, err);
        return 0;
    }

    size_t min_len = 1, offset = 0, limit = 200;
    size_t row_filter = 0, pair_a = 0, pair_b = 0;
    bool has_row = studio_json_get_bool(json, len, "hasRowFilter", false);
    bool has_pair = studio_json_get_bool(json, len, "hasPairFilter", false);

    if (!studio_json_get_size(json, len, "minLength", 1, false, &min_len) || min_len == 0 ||
        !studio_json_get_size(json, len, "offset", 0, false, &offset) ||
        !studio_json_get_size(json, len, "limit", 200, false, &limit) ||
        (has_row && !studio_json_get_size(json, len, "rowFilter", 0, true, &row_filter)) ||
        (has_pair && (!studio_json_get_size(json, len, "pairA", 0, true, &pair_a) ||
                      !studio_json_get_size(json, len, "pairB", 0, true, &pair_b)))) {
        free(panel.alleles);
        studio_json_write_error(stdout, "Invalid query arguments for matches.");
        return 0;
    }
    if (limit == 0 || limit > 2000) {
        limit = 2000;
    }

    char *algo = NULL;
    bool use_brute = false;
    if (studio_json_get_string(json, len, "algorithm", &algo, NULL)) {
        use_brute = (strcmp(algo, "brute") == 0);
        free(algo);
    }

    PbwtMatch *items = malloc(limit * sizeof *items);
    if (items == NULL) {
        free(panel.alleles);
        studio_json_write_error(stdout, "Out of memory allocating match page.");
        return 0;
    }

    MatchQueryCtx ctx = {
        .has_row_filter = has_row,
        .row_filter = row_filter,
        .has_pair_filter = has_pair,
        .pair_a = pair_a,
        .pair_b = pair_b,
        .offset = offset,
        .limit = limit,
        .items = items,
    };

    size_t comparisons = 0;
    struct timespec t0, t1;
    clock_gettime(CLOCK_MONOTONIC, &t0);
    PbwtStatus status = use_brute
                            ? brute_force_find_matches_counted(&panel, min_len, matches_sink, &ctx,
                                                               &comparisons)
                            : pbwt_find_matches(&panel, min_len, matches_sink, &ctx);
    clock_gettime(CLOCK_MONOTONIC, &t1);

    if (status != PBWT_OK) {
        free(items);
        free(panel.alleles);
        studio_json_write_error(stdout, "Matcher failed on panel.");
        return 0;
    }

    bool truncated = (ctx.offset + ctx.item_count) < ctx.total_filtered;
    printf("{\"ok\":true,\"algorithm\":\"%s\",\"minLength\":%zu,\"rowCount\":%zu,\"siteCount\":%zu,"
           "\"totalUnfiltered\":%zu,\"totalFiltered\":%zu,\"offset\":%zu,\"limit\":%zu,"
           "\"truncated\":%s,\"elapsedMs\":%.6f,\"comparisons\":%zu,\"matches\":[",
           use_brute ? "brute" : "pbwt", min_len, panel.row_count, panel.site_count,
           ctx.total_unfiltered, ctx.total_filtered, ctx.offset, ctx.limit,
           truncated ? "true" : "false", monotonic_ms(t0, t1), comparisons);

    for (size_t i = 0; i < ctx.item_count; i++) {
        if (i > 0) fputc(',', stdout);
        write_match_obj(stdout, &ctx.items[i]);
    }
    fputs("],\"streamSample\":[", stdout);
    for (size_t i = 0; i < ctx.stream_sample_count; i++) {
        if (i > 0) fputc(',', stdout);
        write_match_obj(stdout, &ctx.stream_sample[i]);
    }
    fputs("]}\n", stdout);

    free(items);
    free(panel.alleles);
    return 0;
}

/* -------------------------------------------------------------------------
 * Action: top_k
 * ------------------------------------------------------------------------- */
typedef struct {
    HeapEventType type;
    PbwtMatch incoming;
    size_t index_a;
    size_t index_b;
    size_t count;
    size_t capacity;
    size_t limit;
    PbwtMatch *snapshot;
} StoredHeapEvent;

typedef struct {
    StoredHeapEvent *events;
    size_t event_count;
    size_t event_total;
    size_t max_events;
    bool events_truncated;
    size_t total_streamed_matches;
} HeapTraceCollector;

static const char *heap_event_name(HeapEventType t) {
    switch (t) {
    case HEAP_EVT_INCOMING: return "INCOMING";
    case HEAP_EVT_INSERT: return "INSERT";
    case HEAP_EVT_SIFT_UP_SWAP: return "SIFT_UP_SWAP";
    case HEAP_EVT_ROOT_COMPARE: return "ROOT_COMPARE";
    case HEAP_EVT_ROOT_REPLACE: return "ROOT_REPLACE";
    case HEAP_EVT_SIFT_DOWN_SWAP: return "SIFT_DOWN_SWAP";
    case HEAP_EVT_REJECT: return "REJECT";
    case HEAP_EVT_FINAL_POP: return "FINAL_POP";
    default: return "UNKNOWN";
    }
}

static bool record_heap_trace(const HeapTraceEvent *ev, void *context) {
    HeapTraceCollector *col = context;
    if (ev->type == HEAP_EVT_INCOMING) {
        col->total_streamed_matches++;
    }
    col->event_total++;
    if (col->event_count >= col->max_events) {
        col->events_truncated = true;
        return true; /* keep counting incoming matches */
    }
    StoredHeapEvent *dst = &col->events[col->event_count++];
    dst->type = ev->type;
    dst->incoming = ev->incoming;
    dst->index_a = ev->index_a;
    dst->index_b = ev->index_b;
    dst->count = ev->count;
    dst->capacity = ev->capacity;
    dst->limit = ev->limit;
    dst->snapshot = NULL;
    if (ev->count > 0 && ev->snapshot != NULL) {
        dst->snapshot = malloc(ev->count * sizeof *dst->snapshot);
        if (dst->snapshot != NULL) {
            memcpy(dst->snapshot, ev->snapshot, ev->count * sizeof *dst->snapshot);
        }
    }
    return true;
}

typedef struct {
    PbwtMatch *items;
    size_t count;
    size_t cap;
} TopKResultBuf;

static bool collect_top_k_result(const PbwtMatch *m, void *context) {
    TopKResultBuf *buf = context;
    if (buf->count < buf->cap) {
        buf->items[buf->count++] = *m;
    }
    return true;
}

static int handle_top_k(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    const char *err = NULL;
    if (!load_request_panel(json, len, &panel, &err)) {
        studio_json_write_error(stdout, err);
        return 0;
    }

    size_t min_len = 1, k = 5, max_events = 400;
    if (!studio_json_get_size(json, len, "minLength", 1, false, &min_len) || min_len == 0 ||
        !studio_json_get_size(json, len, "k", 5, false, &k) || k == 0 || k > 1000 ||
        !studio_json_get_size(json, len, "maxEvents", 400, false, &max_events)) {
        free(panel.alleles);
        studio_json_write_error(stdout, "Invalid Top-K arguments (require minLength >= 1, 1 <= k <= 1000).");
        return 0;
    }
    if (max_events == 0 || max_events > 1000) {
        max_events = 1000;
    }

    StoredHeapEvent *events = calloc(max_events, sizeof *events);
    PbwtMatch *results = malloc(k * sizeof *results);
    if (events == NULL || results == NULL) {
        free(events);
        free(results);
        free(panel.alleles);
        studio_json_write_error(stdout, "Out of memory allocating Top-K trace buffers.");
        return 0;
    }

    HeapTraceCollector col = {.events = events, .max_events = max_events};
    TopKResultBuf res = {.items = results, .cap = k};

    PbwtStatus status = top_k_find_matches_traced(pbwt_find_matches, &panel, min_len, k,
                                                  collect_top_k_result, &res, record_heap_trace, &col);
    if (status != PBWT_OK) {
        for (size_t i = 0; i < col.event_count; i++) free(events[i].snapshot);
        free(events);
        free(results);
        free(panel.alleles);
        studio_json_write_error(stdout, "Top-K search failed.");
        return 0;
    }

    printf("{\"ok\":true,\"minLength\":%zu,\"k\":%zu,\"totalStreamedMatches\":%zu,"
           "\"eventsCountTotal\":%zu,\"eventsTruncated\":%s,\"results\":[",
           min_len, k, col.total_streamed_matches, col.event_total,
           col.events_truncated ? "true" : "false");
    for (size_t i = 0; i < res.count; i++) {
        if (i > 0) fputc(',', stdout);
        write_match_obj(stdout, &res.items[i]);
    }
    fputs("],\"events\":[", stdout);
    for (size_t i = 0; i < col.event_count; i++) {
        const StoredHeapEvent *e = &col.events[i];
        if (i > 0) fputc(',', stdout);
        fprintf(stdout,
                "{\"seq\":%zu,\"type\":\"%s\",\"indexA\":%zu,\"indexB\":%zu,"
                "\"count\":%zu,\"capacity\":%zu,\"limit\":%zu,\"incoming\":",
                i, heap_event_name(e->type), e->index_a, e->index_b, e->count, e->capacity,
                e->limit);
        write_match_obj(stdout, &e->incoming);
        fputs(",\"snapshot\":[", stdout);
        for (size_t j = 0; j < e->count; j++) {
            if (j > 0) fputc(',', stdout);
            write_match_obj(stdout, &e->snapshot[j]);
        }
        fputs("]}", stdout);
        free(e->snapshot);
    }
    fputs("]}\n", stdout);

    free(events);
    free(results);
    free(panel.alleles);
    return 0;
}

/* -------------------------------------------------------------------------
 * Action: nearest
 * ------------------------------------------------------------------------- */
typedef struct {
    PbwtMatch match;
    bool is_new_best;
    const char *reason;
} NearestTraceItem;

typedef struct {
    size_t row;
    PbwtMatch best;
    size_t total_qualifying;
    NearestTraceItem *events;
    size_t event_count;
    size_t max_events;
    bool truncated;
} NearestTraceCtx;

static bool trace_nearest_sink(const PbwtMatch *match, void *context) {
    NearestTraceCtx *ctx = context;
    if (match->row_a != ctx->row && match->row_b != ctx->row) {
        return true;
    }
    ctx->total_qualifying++;

    PbwtMatch best = ctx->best;
    size_t length = match->end - match->start;
    size_t best_length = best.end - best.start;
    size_t other = match->row_a == ctx->row ? match->row_b : match->row_a;
    size_t best_other = best.row_a == ctx->row ? best.row_b : best.row_a;

    bool update = false;
    const char *reason = "shorter_than_current_best";
    if (best.end == 0) {
        update = true;
        reason = "initial_best";
    } else if (length > best_length) {
        update = true;
        reason = "longer_match";
    } else if (length == best_length) {
        if (other < best_other) {
            update = true;
            reason = "tie_smaller_partner_row";
        } else if (other == best_other && match->start < best.start) {
            update = true;
            reason = "tie_earlier_start";
        } else {
            reason = "tie_not_preferred";
        }
    }

    if (update) {
        ctx->best = *match;
    }
    if (ctx->event_count < ctx->max_events) {
        ctx->events[ctx->event_count++] = (NearestTraceItem){
            .match = *match,
            .is_new_best = update,
            .reason = reason,
        };
    } else {
        ctx->truncated = true;
    }
    return true;
}

static int handle_nearest(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    const char *err = NULL;
    if (!load_request_panel(json, len, &panel, &err)) {
        studio_json_write_error(stdout, err);
        return 0;
    }

    size_t row = 0, min_len = 1;
    if (!studio_json_get_size(json, len, "row", 0, true, &row) ||
        !studio_json_get_size(json, len, "minLength", 1, false, &min_len) || min_len == 0 ||
        row >= panel.row_count) {
        free(panel.alleles);
        studio_json_write_error(stdout, "Invalid nearest-match parameters (check row < rowCount and minLength >= 1).");
        return 0;
    }

    const size_t max_events = 250;
    NearestTraceItem *events = malloc(max_events * sizeof *events);
    if (events == NULL) {
        free(panel.alleles);
        studio_json_write_error(stdout, "Out of memory allocating nearest-match trace.");
        return 0;
    }

    NearestTraceCtx ctx = {.row = row, .events = events, .max_events = max_events};
    PbwtStatus status = pbwt_find_matches(&panel, min_len, trace_nearest_sink, &ctx);
    if (status != PBWT_OK) {
        free(events);
        free(panel.alleles);
        studio_json_write_error(stdout, "Nearest-match search failed.");
        return 0;
    }

    printf("{\"ok\":true,\"row\":%zu,\"minLength\":%zu,\"totalQualifyingForRow\":%zu,"
           "\"hasBestMatch\":%s,\"eventsTruncated\":%s",
           row, min_len, ctx.total_qualifying, ctx.best.end > 0 ? "true" : "false",
           ctx.truncated ? "true" : "false");

    if (ctx.best.end > 0) {
        size_t partner = ctx.best.row_a == row ? ctx.best.row_b : ctx.best.row_a;
        fputs(",\"bestMatch\":", stdout);
        write_match_obj(stdout, &ctx.best);
        printf(",\"partnerRow\":%zu", partner);
    } else {
        fputs(",\"bestMatch\":null,\"partnerRow\":null", stdout);
    }

    fputs(",\"events\":[", stdout);
    for (size_t i = 0; i < ctx.event_count; i++) {
        if (i > 0) fputc(',', stdout);
        fputs("{\"seq\":", stdout);
        fprintf(stdout, "%zu,\"isNewBest\":%s,\"reason\":\"%s\",\"match\":",
                i, ctx.events[i].is_new_best ? "true" : "false", ctx.events[i].reason);
        write_match_obj(stdout, &ctx.events[i].match);
        fputc('}', stdout);
    }
    fputs("]}\n", stdout);

    free(events);
    free(panel.alleles);
    return 0;
}

/* -------------------------------------------------------------------------
 * Action: tree
 * ------------------------------------------------------------------------- */
typedef struct {
    size_t rows;
    bool first;
} TreeStepJsonCtx;

static bool write_tree_step_json(const TreeClusterStep *s, void *context) {
    TreeStepJsonCtx *ctx = context;
    if (!ctx->first) fputc(',', stdout);
    ctx->first = false;
    fprintf(stdout,
            "{\"step\":%zu,\"leftSlot\":%zu,\"rightSlot\":%zu,"
            "\"leftNodeId\":%zu,\"rightNodeId\":%zu,\"newNodeId\":%zu,"
            "\"distance\":%.6f,\"newSize\":%zu,\"active\":[",
            s->step, s->left_slot, s->right_slot, s->left_node_id, s->right_node_id,
            s->new_node_id, s->distance, s->new_size);
    for (size_t i = 0; i < ctx->rows; i++) {
        if (i > 0) fputc(',', stdout);
        if (s->active[i] == SIZE_MAX) {
            fputs("null", stdout);
        } else {
            fprintf(stdout, "%zu", s->active[i]);
        }
    }
    fputs("],\"matrix\":[", stdout);
    for (size_t i = 0; i < ctx->rows * ctx->rows; i++) {
        if (i > 0) fputc(',', stdout);
        fprintf(stdout, "%.6f", s->matrix[i]);
    }
    fputs("]}", stdout);
    return true;
}

static int handle_tree(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    const char *err = NULL;
    if (!load_request_panel(json, len, &panel, &err)) {
        studio_json_write_error(stdout, err);
        return 0;
    }

    size_t rows = panel.row_count;
    if (rows > MAX_TREE_ROWS) {
        free(panel.alleles);
        studio_json_write_error(
            stdout,
            "Similarity Tree clustering has O(M^2) memory and O(M^3) time; visualization is capped at M <= 64 haplotypes.");
        return 0;
    }

    size_t start = 0, end = panel.site_count;
    if (!studio_json_get_size(json, len, "start", 0, false, &start) ||
        !studio_json_get_size(json, len, "end", panel.site_count, false, &end) ||
        start >= end || end > panel.site_count) {
        free(panel.alleles);
        studio_json_write_error(stdout, "Invalid marker window: require 0 <= start < end <= siteCount.");
        return 0;
    }

    /* Stream mergeSteps directly during clustering, then write initial matrices and nodes */
    printf("{\"ok\":true,\"rows\":%zu,\"start\":%zu,\"end\":%zu,\"windowLength\":%zu,"
           "\"mergeSteps\":[",
           rows, start, end, end - start);

    HaplotypeTreeData tree_data = {0};
    TreeStepJsonCtx step_ctx = {.rows = rows, .first = true};
    PbwtStatus status =
        haplotype_tree_compute_traced(&panel, start, end, &tree_data, write_tree_step_json, &step_ctx);
    if (status != PBWT_OK) {
        haplotype_tree_data_free(&tree_data);
        free(panel.alleles);
        /* Reset impossible mid-line, emit closing error flag? Actually rows <= 64 & valid bounds means only OOM could fail */
        fputs("],\"error\":\"Tree computation failed.\"}\n", stdout);
        return 0;
    }

    fputs("],\"initialDistances\":[", stdout);
    for (size_t i = 0; i < rows * rows; i++) {
        if (i > 0) fputc(',', stdout);
        fprintf(stdout, "%.6f", tree_data.initial_distances[i]);
    }
    fputs("],\"longestMatchLens\":[", stdout);
    for (size_t i = 0; i < rows * rows; i++) {
        if (i > 0) fputc(',', stdout);
        fprintf(stdout, "%zu", tree_data.longest_match_len[i]);
    }
    fputs("],\"nodes\":[", stdout);
    size_t total_nodes = 2 * rows - 1;
    for (size_t i = 0; i < total_nodes; i++) {
        const TreeNode *n = &tree_data.nodes[i];
        if (i > 0) fputc(',', stdout);
        fprintf(stdout, "{\"id\":%zu,\"left\":%zu,\"right\":%zu,\"size\":%zu,\"distance\":%.6f}",
                i, n->left, n->right, n->size, n->distance);
    }
    fputs("]}\n", stdout);

    haplotype_tree_data_free(&tree_data);
    free(panel.alleles);
    return 0;
}

/* -------------------------------------------------------------------------
 * Action: benchmark
 * ------------------------------------------------------------------------- */
typedef struct {
    PbwtMatch *items;
    size_t count;
    size_t cap;
    bool overflow;
} VerifyList;

static bool bench_count_sink(const PbwtMatch *m, void *ctx) {
    (void)m;
    size_t *c = ctx;
    (*c)++;
    return true;
}

static bool bench_collect_sink(const PbwtMatch *m, void *ctx) {
    VerifyList *list = ctx;
    if (list->count >= list->cap) {
        list->overflow = true;
        return false;
    }
    list->items[list->count++] = *m;
    return true;
}

static int handle_benchmark(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    bool use_active_panel = studio_json_get_bool(json, len, "usePanelText", false);
    size_t min_len = 16, reps = 3, seed = 2014, ancestors = 8, mut_pct = 2;

    if (!studio_json_get_size(json, len, "minLength", 16, false, &min_len) || min_len == 0 ||
        !studio_json_get_size(json, len, "repetitions", 3, false, &reps) || reps == 0 || reps > 10) {
        studio_json_write_error(stdout, "Invalid benchmark parameters (minLength >= 1, repetitions 1..10).");
        return 0;
    }

    if (use_active_panel) {
        const char *err = NULL;
        if (!load_request_panel(json, len, &panel, &err)) {
            studio_json_write_error(stdout, err);
            return 0;
        }
    } else {
        size_t rows = 500, sites = 64;
        if (!studio_json_get_size(json, len, "rows", 500, false, &rows) ||
            !studio_json_get_size(json, len, "sites", 64, false, &sites) ||
            !studio_json_get_size(json, len, "seed", 2014, false, &seed) ||
            !studio_json_get_size(json, len, "ancestors", 8, false, &ancestors) ||
            !studio_json_get_size(json, len, "mutationPercent", 2, false, &mut_pct) ||
            rows == 0 || sites == 0 || rows > 10000 || sites > 2048 ||
            rows > 2000000 / sites || seed > UINT32_MAX || ancestors == 0 || ancestors > 64 ||
            mut_pct > 100) {
            studio_json_write_error(
                stdout,
                "Benchmark limits exceeded (rows 1..10000, sites 1..2048, cells <= 2M).");
            return 0;
        }
        if (generate_panel_in_memory(rows, sites, (uint32_t)seed, ancestors, mut_pct, &panel) != PBWT_OK) {
            studio_json_write_error(stdout, "Failed to allocate synthetic benchmark panel.");
            return 0;
        }
    }

    double pbwt_ms[10] = {0};
    double brute_ms[10] = {0};
    double pbwt_sorted[10] = {0};
    double brute_sorted[10] = {0};
    size_t pbwt_count = 0;
    size_t brute_count = 0;
    bool run_brute = ((double)panel.row_count * (double)panel.row_count * (double)panel.site_count) <= 2.5e9;

    for (size_t r = 0; r < reps; r++) {
        size_t c1 = 0;
        struct timespec t0, t1;
        clock_gettime(CLOCK_MONOTONIC, &t0);
        PbwtStatus s1 = pbwt_find_matches(&panel, min_len, bench_count_sink, &c1);
        clock_gettime(CLOCK_MONOTONIC, &t1);
        if (s1 != PBWT_OK) {
            free(panel.alleles);
            studio_json_write_error(stdout, "PBWT benchmark run failed.");
            return 0;
        }
        pbwt_ms[r] = monotonic_ms(t0, t1);
        pbwt_sorted[r] = pbwt_ms[r];
        pbwt_count = c1;

        if (run_brute) {
            size_t c2 = 0;
            clock_gettime(CLOCK_MONOTONIC, &t0);
            PbwtStatus s2 = brute_force_find_matches(&panel, min_len, bench_count_sink, &c2);
            clock_gettime(CLOCK_MONOTONIC, &t1);
            if (s2 != PBWT_OK) {
                free(panel.alleles);
                studio_json_write_error(stdout, "Brute-force benchmark run failed.");
                return 0;
            }
            brute_ms[r] = monotonic_ms(t0, t1);
            brute_sorted[r] = brute_ms[r];
            brute_count = c2;
        }
    }

    /* Instrumented single pass for exact operation counters */
    size_t brute_comparisons = 0;
    if (run_brute) {
        size_t dummy = 0;
        brute_force_find_matches_counted(&panel, min_len, bench_count_sink, &dummy, &brute_comparisons);
    }

    /* Correctness verification */
    bool verified = false;
    const char *verify_mode = "skipped_brute";
    if (run_brute) {
        if (pbwt_count <= MAX_EXACT_VERIFY_MATCHES && brute_count == pbwt_count) {
            verify_mode = "exact_sorted_records";
            if (pbwt_count == 0) {
                verified = true;
            } else {
                PbwtMatch *a1 = malloc(pbwt_count * sizeof *a1);
                PbwtMatch *a2 = malloc(pbwt_count * sizeof *a2);
                if (a1 != NULL && a2 != NULL) {
                    VerifyList l1 = {.items = a1, .cap = pbwt_count};
                    VerifyList l2 = {.items = a2, .cap = pbwt_count};
                    if (pbwt_find_matches(&panel, min_len, bench_collect_sink, &l1) == PBWT_OK &&
                        brute_force_find_matches(&panel, min_len, bench_collect_sink, &l2) == PBWT_OK &&
                        l1.count == l2.count && !l1.overflow && !l2.overflow) {
                        qsort(a1, l1.count, sizeof *a1, compare_matches);
                        qsort(a2, l2.count, sizeof *a2, compare_matches);
                        verified = true;
                        for (size_t i = 0; i < l1.count; i++) {
                            if (compare_matches(&a1[i], &a2[i]) != 0) {
                                verified = false;
                                break;
                            }
                        }
                    }
                }
                free(a1);
                free(a2);
            }
        } else {
            verify_mode = "match_count";
            verified = (pbwt_count == brute_count);
        }
    }

    qsort(pbwt_sorted, reps, sizeof(double), compare_doubles);
    double pbwt_median = pbwt_sorted[reps / 2];
    double pbwt_min = pbwt_sorted[0];
    double pbwt_max = pbwt_sorted[reps - 1];

    double brute_median = 0.0, brute_min = 0.0, brute_max = 0.0, speedup = 0.0;
    if (run_brute) {
        qsort(brute_sorted, reps, sizeof(double), compare_doubles);
        brute_median = brute_sorted[reps / 2];
        brute_min = brute_sorted[0];
        brute_max = brute_sorted[reps - 1];
        if (pbwt_median > 0.0) {
            speedup = brute_median / pbwt_median;
        }
    }

    size_t col_updates = panel.site_count;
    size_t order_writes = panel.row_count * panel.site_count;
    size_t div_writes = panel.row_count * panel.site_count;

    printf("{\"ok\":true,\"rows\":%zu,\"sites\":%zu,\"minLength\":%zu,\"repetitions\":%zu,"
           "\"matchCount\":%zu,\"bruteRan\":%s,\"correctnessVerified\":%s,\"verificationMode\":\"%s\","
           "\"pbwtMedianMs\":%.6f,\"pbwtMinMs\":%.6f,\"pbwtMaxMs\":%.6f,"
           "\"bruteMedianMs\":%.6f,\"bruteMinMs\":%.6f,\"bruteMaxMs\":%.6f,\"speedup\":%.3f,"
           "\"counters\":{\"bruteComparisons\":%zu,\"pbwtColumnUpdates\":%zu,"
           "\"pbwtOrderWrites\":%zu,\"pbwtDivergenceWrites\":%zu,\"emittedMatches\":%zu},"
           "\"pbwtRunsMs\":[",
           panel.row_count, panel.site_count, min_len, reps, pbwt_count,
           run_brute ? "true" : "false", verified ? "true" : "false", verify_mode,
           pbwt_median, pbwt_min, pbwt_max, brute_median, brute_min, brute_max, speedup,
           brute_comparisons, col_updates, order_writes, div_writes, pbwt_count);

    for (size_t r = 0; r < reps; r++) {
        if (r > 0) fputc(',', stdout);
        fprintf(stdout, "%.6f", pbwt_ms[r]);
    }
    fputs("],\"bruteRunsMs\":[", stdout);
    if (run_brute) {
        for (size_t r = 0; r < reps; r++) {
            if (r > 0) fputc(',', stdout);
            fprintf(stdout, "%.6f", brute_ms[r]);
        }
    }
    fputs("]}\n", stdout);

    free(panel.alleles);
    return 0;
}

int main(void) {
    size_t len = 0;
    char *json = studio_read_stdin(MAX_STDIN_BYTES, &len);
    if (json == NULL) {
        studio_json_write_error(stdout, "Failed to read request JSON or input exceeded 64 MB limit.");
        return 0;
    }

    char *action = NULL;
    if (!studio_json_get_string(json, len, "action", &action, NULL)) {
        free(json);
        studio_json_write_error(stdout, "Missing 'action' field in request.");
        return 0;
    }

    int rc = 0;
    if (strcmp(action, "validate") == 0) {
        rc = handle_validate(json, len);
    } else if (strcmp(action, "generate") == 0) {
        rc = handle_generate(json, len);
    } else if (strcmp(action, "pbwt_trace") == 0) {
        rc = handle_pbwt_trace(json, len);
    } else if (strcmp(action, "matches") == 0) {
        rc = handle_matches(json, len);
    } else if (strcmp(action, "top_k") == 0) {
        rc = handle_top_k(json, len);
    } else if (strcmp(action, "nearest") == 0) {
        rc = handle_nearest(json, len);
    } else if (strcmp(action, "tree") == 0) {
        rc = handle_tree(json, len);
    } else if (strcmp(action, "benchmark") == 0) {
        rc = handle_benchmark(json, len);
    } else {
        studio_json_write_error(stdout, "Unknown action.");
    }

    free(action);
    free(json);
    return rc;
}
