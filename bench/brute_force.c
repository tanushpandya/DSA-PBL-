#include "brute_force.h"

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
