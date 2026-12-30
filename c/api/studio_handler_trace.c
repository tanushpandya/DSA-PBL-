#include "matching.h"
#include "studio_api_common.h"
#include "studio_json.h"
#include <stdlib.h>
#include <string.h>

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

int studio_handle_pbwt_trace(const char *json, size_t len) {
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
            stdout, "Step-by-step PBWT animation is limited to M <= 128 haplotypes to avoid huge "
                    "browser trace payloads. Use Match Explorer or Benchmarks for larger panels.");
        return 0;
    }

    size_t w_start = 0;
    size_t default_end = sites <= MAX_TRACE_WINDOW ? sites : MAX_TRACE_WINDOW;
    size_t w_end = default_end;
    if (!studio_json_get_size(json, len, "windowStart", 0, false, &w_start) ||
        !studio_json_get_size(json, len, "windowEnd", default_end, false, &w_end) ||
        w_start >= w_end || w_end > sites || (w_end - w_start) > MAX_TRACE_WINDOW) {
        free(panel.alleles);
        studio_json_write_error(stdout, "Invalid trace marker window: require 0 <= windowStart < "
                                        "windowEnd <= siteCount and window length <= 64.");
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

    printf(
        "{\"ok\":true,\"rowCount\":%zu,\"siteCount\":%zu,\"windowStart\":%zu,\"windowEnd\":%zu,"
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
        if (site > w_start)
            fputc(',', stdout);
        const uint8_t *col = panel.alleles + site * rows;

        StepEventBuf ev_buf = {ev_items, 0, rows};
        fputs("{\"site\":", stdout);
        fprintf(stdout, "%zu,\"prefixEnd\":%zu", site, site + 1);

        fputs(",\"columnAlleles\":[", stdout);
        for (size_t r = 0; r < rows; r++) {
            if (r > 0)
                fputc(',', stdout);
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
                if (!first_z)
                    fputc(',', stdout);
                fprintf(stdout, "%zu", row);
                first_z = false;
            }
        }
        fputs("],\"onePartition\":[", stdout);
        bool first_o = true;
        for (size_t rank = 0; rank < rows; rank++) {
            size_t row = current.order[rank];
            if (col[row] == 1) {
                if (!first_o)
                    fputc(',', stdout);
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
            if (i > 0)
                fputc(',', stdout);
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
