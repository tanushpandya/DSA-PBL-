#ifndef PBWT_INTERNAL_H
#define PBWT_INTERNAL_H

#include "pbwt.h"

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

/* Convert the order and divergence before site to their values after site. */
PbwtStatus pbwt_step(const uint8_t *alleles, size_t rows, size_t site, PbwtColumn current,
                     PbwtColumn next);

/* Instrumented variant of pbwt_step that emits per-rank trace events when sink != NULL. */
PbwtStatus pbwt_step_traced(const uint8_t *alleles, size_t rows, size_t site, PbwtColumn current,
                            PbwtColumn next, PbwtStepEventSink sink, void *context);

#endif
