#ifndef PBWT_TOP_K_H
#define PBWT_TOP_K_H

#include "pbwt.h"

typedef PbwtStatus (*PbwtMatcher)(const HaplotypePanel *panel, size_t min_length,
                                  PbwtMatchSink sink, void *context);

typedef enum {
    HEAP_EVT_INCOMING = 0,
    HEAP_EVT_INSERT,
    HEAP_EVT_SIFT_UP_SWAP,
    HEAP_EVT_ROOT_COMPARE,
    HEAP_EVT_ROOT_REPLACE,
    HEAP_EVT_SIFT_DOWN_SWAP,
    HEAP_EVT_REJECT,
    HEAP_EVT_FINAL_POP
} HeapEventType;

typedef struct {
    HeapEventType type;
    PbwtMatch incoming;
    size_t index_a;
    size_t index_b;
    size_t count;
    size_t capacity;
    size_t limit;
    const PbwtMatch *snapshot;
} HeapTraceEvent;

typedef bool (*HeapTraceSink)(const HeapTraceEvent *event, void *context);

/* Emit up to k matches, longest first. Ties favor smaller (row_a, row_b, start, end).
 * k must be positive. The heap uses O(k) extra space.
 */
PbwtStatus top_k_find_matches(PbwtMatcher matcher, const HaplotypePanel *panel, size_t min_length,
                              size_t k, PbwtMatchSink sink, void *context);

/* Instrumented variant of top_k_find_matches exposing genuine MatchHeap events. */
PbwtStatus top_k_find_matches_traced(PbwtMatcher matcher, const HaplotypePanel *panel,
                                     size_t min_length, size_t k, PbwtMatchSink sink,
                                     void *context, HeapTraceSink trace_sink, void *trace_context);

#endif
