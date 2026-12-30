#include "matching.h"
#include <stdlib.h>

/* PBWT marker update */

PbwtStatus pbwt_step_traced(const uint8_t *alleles, size_t rows, size_t site, PbwtColumn current,
                            PbwtColumn next, PbwtStepEventSink sink, void *context) {
    /* The next order is a stable partition: all zero rows, then all one rows. */
    size_t zeros = 0;
    for (size_t row = 0; row < rows; row++) {
        if (alleles[row] > 1) {
            return PBWT_INVALID_INPUT;
        }
        zeros += alleles[row] == 0;
    }

    size_t position[2] = {0, zeros};

    /* Track the largest divergence since the previous row of each allele.
     * This is the start position of the new shared suffix for that allele. */
    size_t divergence[2] = {site + 1, site + 1};
    for (size_t rank = 0; rank < rows; rank++) {
        size_t row = current.order[rank];
        size_t boundary = current.divergence[rank];

        /* Carry the old boundary forward for both allele groups. When a row
         * of one group is placed, that group's running value is consumed and
         * reset; the other group keeps accumulating the maximum boundary. */
        for (size_t bit = 0; bit < 2; bit++) {
            if (boundary > divergence[bit]) {
                divergence[bit] = boundary;
            }
        }
        uint8_t allele = alleles[row];
        size_t new_div = divergence[allele];
        size_t target = position[allele]++;
        next.order[target] = row;
        next.divergence[target] = new_div;
        divergence[allele] = 0;

        if (sink != NULL) {
            PbwtStepEvent event = {
                .rank = rank,
                .row = row,
                .old_divergence = boundary,
                .allele = allele,
                .target_rank = target,
                .new_divergence = new_div,
                .running_p = divergence[0],
                .running_q = divergence[1],
            };
            sink(&event, context);
        }
    }
    return PBWT_OK;
}

PbwtStatus pbwt_step(const uint8_t *alleles, size_t rows, size_t site, PbwtColumn current,
                     PbwtColumn next) {
    return pbwt_step_traced(alleles, rows, site, current, next, NULL, NULL);
}

/* PBWT exact-match search */

static bool emit_match(PbwtColumn column, size_t left, size_t right, size_t start, size_t end,
                       PbwtMatchSink sink, void *context) {
    size_t a = column.order[left];
    size_t b = column.order[right];
    PbwtMatch match = {a < b ? a : b, a < b ? b : a, start, end};
    return sink(&match, context);
}

static bool report_block(PbwtColumn column, size_t first, size_t last, const uint8_t *next_alleles,
                         size_t end, PbwtMatchSink sink, void *context) {
    size_t zeros = 0;
    if (next_alleles != NULL) {
        /* Rows in this PBWT block share at least min_length markers up to end.
         * Only pairs split by the next allele can end here and be maximal. */
        for (size_t rank = first; rank < last; rank++) {
            zeros += next_alleles[column.order[rank]] == 0;
        }
        if (zeros == 0 || zeros == last - first) {
            return true;
        }
    }
    /* Start from the smaller next-allele group. Every qualifying pair has
     * exactly one endpoint in that group, so it is emitted only once. */
    uint8_t minority = zeros <= last - first - zeros ? 0 : 1;

    for (size_t rank = first; rank < last; rank++) {
        if (next_alleles != NULL && next_alleles[column.order[rank]] != minority) {
            continue;
        }

        /* Scan from a minority-allele row in both directions. The maximum
         * divergence crossed is the common suffix start. Each cross-allele
         * pair is seen once, so scanning from the smaller group keeps this
         * work bounded by the number of pairs we can emit. */
        size_t start = 0;
        if (next_alleles != NULL) {
            for (size_t left = rank; left > first; left--) {
                if (column.divergence[left] > start) {
                    start = column.divergence[left];
                }
                if (next_alleles[column.order[left - 1]] != minority &&
                    !emit_match(column, left - 1, rank, start, end, sink, context)) {
                    return false;
                }
            }
        }
        start = 0;
        for (size_t right = rank + 1; right < last; right++) {
            if (column.divergence[right] > start) {
                start = column.divergence[right];
            }
            if ((next_alleles == NULL || next_alleles[column.order[right]] != minority) &&
                !emit_match(column, rank, right, start, end, sink, context)) {
                return false;
            }
        }
    }
    return true;
}

static bool report_matches(PbwtColumn column, size_t rows, const uint8_t *next_alleles, size_t end,
                           size_t min_length, PbwtMatchSink sink, void *context) {
    /* end >= min_length is guaranteed by the caller, so end - min_length is
     * safe. A divergence at or before this cutoff joins the same match block. */
    size_t first = 0;
    while (first < rows) {
        size_t last = first + 1;
        // Consecutive ranks sharing a suffix of length L form one block.
        while (last < rows && column.divergence[last] <= end - min_length) {
            last++;
        }
        if (last - first > 1 &&
            !report_block(column, first, last, next_alleles, end, sink, context)) {
            return false;
        }
        first = last;
    }
    return true;
}

PbwtStatus pbwt_find_matches(const HaplotypePanel *panel, size_t min_length, PbwtMatchSink sink,
                             void *context) {
    if (panel == NULL || panel->alleles == NULL || sink == NULL || min_length == 0) {
        return PBWT_INVALID_INPUT;
    }
    size_t rows = panel->row_count;
    size_t sites = panel->site_count;
    if (rows == 0 || sites == 0 || sites > SIZE_MAX / rows) {
        return PBWT_INVALID_INPUT;
    }
    if (rows < 2 || min_length > sites) {
        return PBWT_OK;
    }
    if (rows > SIZE_MAX / (4 * sizeof(size_t))) {
        return PBWT_OUT_OF_MEMORY;
    }

    size_t *work = malloc(4 * rows * sizeof *work);
    if (work == NULL) {
        return PBWT_OUT_OF_MEMORY;
    }
    PbwtColumn current = {work, work + rows};
    PbwtColumn next = {work + 2 * rows, work + 3 * rows};
    for (size_t row = 0; row < rows; row++) {
        current.order[row] = row;
        current.divergence[row] = 0;
    }

    PbwtStatus status = PBWT_OK;
    for (size_t site = 0; site < sites; site++) {
        status = pbwt_step(panel->alleles + site * rows, rows, site, current, next);
        if (status != PBWT_OK) {
            break;
        }
        PbwtColumn previous = current;
        current = next;
        next = previous;

        size_t end = site + 1;
        const uint8_t *next_alleles = end < sites ? panel->alleles + end * rows : NULL;
        if (end >= min_length &&
            !report_matches(current, rows, next_alleles, end, min_length, sink, context)) {
            status = PBWT_STOPPED;
            break;
        }
    }
    free(work);
    return status;
}

/* Brute-force reference matcher */

PbwtStatus brute_force_find_matches_counted(const HaplotypePanel *panel, size_t min_length,
                                            PbwtMatchSink sink, void *context,
                                            size_t *comparisons_out) {
    if (comparisons_out != NULL) {
        *comparisons_out = 0;
    }
    if (panel == NULL || panel->alleles == NULL || sink == NULL || min_length == 0) {
        return PBWT_INVALID_INPUT;
    }

    size_t rows = panel->row_count;
    size_t sites = panel->site_count;
    if (rows == 0 || sites == 0 || sites > SIZE_MAX / rows) {
        return PBWT_INVALID_INPUT;
    }
    if (min_length > sites) {
        return PBWT_OK;
    }

    size_t comparisons = 0;
    for (size_t row_a = 0; row_a < rows - 1; row_a++) {
        for (size_t row_b = row_a + 1; row_b < rows; row_b++) {
            size_t start = 0;

            // The extra iteration closes a run that reaches the last marker.
            for (size_t site = 0;; site++) {
                if (site < sites) {
                    const uint8_t *column = panel->alleles + site * rows;
                    comparisons++;
                    if (column[row_a] == column[row_b]) {
                        continue;
                    }
                }

                if (site - start >= min_length) {
                    PbwtMatch match = {row_a, row_b, start, site};
                    if (!sink(&match, context)) {
                        if (comparisons_out != NULL) {
                            *comparisons_out = comparisons;
                        }
                        return PBWT_STOPPED;
                    }
                }
                if (site == sites || sites - site - 1 < min_length) {
                    break;
                }
                start = site + 1;
            }
        }
    }

    if (comparisons_out != NULL) {
        *comparisons_out = comparisons;
    }
    return PBWT_OK;
}

PbwtStatus brute_force_find_matches(const HaplotypePanel *panel, size_t min_length,
                                    PbwtMatchSink sink, void *context) {
    return brute_force_find_matches_counted(panel, min_length, sink, context, NULL);
}
