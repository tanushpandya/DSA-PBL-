#include "studio_api_common.h"
#include "studio_json.h"
#include "top_k.h"
#include <stdlib.h>
#include <string.h>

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
    case HEAP_EVT_INCOMING:
        return "INCOMING";
    case HEAP_EVT_INSERT:
        return "INSERT";
    case HEAP_EVT_SIFT_UP_SWAP:
        return "SIFT_UP_SWAP";
    case HEAP_EVT_ROOT_COMPARE:
        return "ROOT_COMPARE";
    case HEAP_EVT_ROOT_REPLACE:
        return "ROOT_REPLACE";
    case HEAP_EVT_SIFT_DOWN_SWAP:
        return "SIFT_DOWN_SWAP";
    case HEAP_EVT_REJECT:
        return "REJECT";
    case HEAP_EVT_FINAL_POP:
        return "FINAL_POP";
    default:
        return "UNKNOWN";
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

int studio_handle_top_k(const char *json, size_t len) {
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
        studio_json_write_error(
            stdout, "Invalid Top-K arguments (require minLength >= 1, 1 <= k <= 1000).");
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

    PbwtStatus status = top_k_find_matches_traced(
        pbwt_find_matches, &panel, min_len, k, collect_top_k_result, &res, record_heap_trace, &col);
    if (status != PBWT_OK) {
        for (size_t i = 0; i < col.event_count; i++)
            free(events[i].snapshot);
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
        if (i > 0)
            fputc(',', stdout);
        write_match_obj(stdout, &res.items[i]);
    }
    fputs("],\"events\":[", stdout);
    for (size_t i = 0; i < col.event_count; i++) {
        const StoredHeapEvent *e = &col.events[i];
        if (i > 0)
            fputc(',', stdout);
        fprintf(stdout,
                "{\"seq\":%zu,\"type\":\"%s\",\"indexA\":%zu,\"indexB\":%zu,"
                "\"count\":%zu,\"capacity\":%zu,\"limit\":%zu,\"incoming\":",
                i, heap_event_name(e->type), e->index_a, e->index_b, e->count, e->capacity,
                e->limit);
        write_match_obj(stdout, &e->incoming);
        fputs(",\"snapshot\":[", stdout);
        for (size_t j = 0; j < e->count; j++) {
            if (j > 0)
                fputc(',', stdout);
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

int studio_handle_nearest(const char *json, size_t len) {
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
        studio_json_write_error(
            stdout, "Invalid nearest-match parameters (check row < rowCount and minLength >= 1).");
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
        if (i > 0)
            fputc(',', stdout);
        fputs("{\"seq\":", stdout);
        fprintf(stdout, "%zu,\"isNewBest\":%s,\"reason\":\"%s\",\"match\":", i,
                ctx.events[i].is_new_best ? "true" : "false", ctx.events[i].reason);
        write_match_obj(stdout, &ctx.events[i].match);
        fputc('}', stdout);
    }
    fputs("]}\n", stdout);

    free(events);
    free(panel.alleles);
    return 0;
}
