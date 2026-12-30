#ifndef PBWT_MATCHING_H
#define PBWT_MATCHING_H

#include "panel.h"

#include <stdbool.h>

typedef struct {
    size_t row_a;
    size_t row_b;
    size_t start;
    size_t end;
} PbwtMatch;

/* A matcher sends each result to this callback. Return false to stop the scan. */
typedef bool (*PbwtMatchSink)(const PbwtMatch *match, void *context);

/* Common function type used by top-K ranking and timing wrappers. */
typedef PbwtStatus (*PbwtMatcher)(const HaplotypePanel *panel, size_t min_length,
                                  PbwtMatchSink sink, void *context);

typedef struct {
    size_t *order;
    size_t *divergence;
} PbwtColumn;

typedef struct {
    size_t rank;
    size_t row;
    size_t old_divergence;
    uint8_t allele;
    size_t target_rank;
    size_t new_divergence;
    size_t running_p;
    size_t running_q;
} PbwtStepEvent;

typedef void (*PbwtStepEventSink)(const PbwtStepEvent *event, void *context);

/*
 * Emit every maximal exact run of at least min_length markers once.
 * Rows satisfy row_a < row_b. Marker indices are zero-based and [start, end)
 * is half-open. min_length must be positive. Output order is unspecified.
 */
PbwtStatus pbwt_find_matches(const HaplotypePanel *panel, size_t min_length, PbwtMatchSink sink,
                             void *context);

/* Compare each row pair directly; used as the straightforward reference algorithm. */
PbwtStatus brute_force_find_matches(const HaplotypePanel *panel, size_t min_length,
                                    PbwtMatchSink sink, void *context);

/* Instrumented reference matcher that also reports allele comparisons. */
PbwtStatus brute_force_find_matches_counted(const HaplotypePanel *panel, size_t min_length,
                                            PbwtMatchSink sink, void *context,
                                            size_t *comparisons_out);

/* Advance PBWT order and divergence arrays by one marker. */
PbwtStatus pbwt_step(const uint8_t *alleles, size_t rows, size_t site, PbwtColumn current,
                     PbwtColumn next);

/* Same step operation with a per-rank trace callback. */
PbwtStatus pbwt_step_traced(const uint8_t *alleles, size_t rows, size_t site, PbwtColumn current,
                            PbwtColumn next, PbwtStepEventSink sink, void *context);

#endif
