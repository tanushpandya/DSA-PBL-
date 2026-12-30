#define _POSIX_C_SOURCE 200809L

#include "matching.h"
#include "studio_api_common.h"
#include "studio_json.h"
#include <stdlib.h>
#include <string.h>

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

int studio_handle_matches(const char *json, size_t len) {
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
    PbwtStatus status = use_brute ? brute_force_find_matches_counted(&panel, min_len, matches_sink,
                                                                     &ctx, &comparisons)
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
        if (i > 0)
            fputc(',', stdout);
        write_match_obj(stdout, &ctx.items[i]);
    }
    fputs("],\"streamSample\":[", stdout);
    for (size_t i = 0; i < ctx.stream_sample_count; i++) {
        if (i > 0)
            fputc(',', stdout);
        write_match_obj(stdout, &ctx.stream_sample[i]);
    }
    fputs("]}\n", stdout);

    free(items);
    free(panel.alleles);
    return 0;
}
