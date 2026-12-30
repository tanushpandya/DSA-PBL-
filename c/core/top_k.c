#include "top_k.h"
#include <stdlib.h>

typedef struct {
    PbwtMatch *matches;
    size_t count;
    size_t capacity;
    size_t limit;
    bool allocation_failed;
    HeapTraceSink trace_sink;
    void *trace_context;
    bool trace_active;
} MatchHeap;

/* The heap root is the weakest retained match. That makes it the candidate
 * to replace whenever a stronger match arrives. */
static void emit_heap_event(MatchHeap *heap, HeapEventType type, const PbwtMatch *incoming,
                            size_t index_a, size_t index_b) {
    if (!heap->trace_active || heap->trace_sink == NULL) {
        return;
    }
    HeapTraceEvent event = {
        .type = type,
        .incoming = incoming != NULL ? *incoming : (PbwtMatch){0},
        .index_a = index_a,
        .index_b = index_b,
        .count = heap->count,
        .capacity = heap->capacity,
        .limit = heap->limit,
        .snapshot = heap->matches,
    };
    if (!heap->trace_sink(&event, heap->trace_context)) {
        heap->trace_active = false;
    }
}

/* A negative result means the left match ranks lower. */
static int compare_matches(const void *left, const void *right) {
    const PbwtMatch *a = left;
    const PbwtMatch *b = right;
    size_t length_a = a->end - a->start;
    size_t length_b = b->end - b->start;
    /* Better matches compare greater: longer first, then smaller row IDs and
     * earlier start positions. qsort uses the same ordering at the end. */
    if (length_a != length_b) {
        return length_a < length_b ? -1 : 1;
    }
    if (a->row_a != b->row_a) {
        return a->row_a > b->row_a ? -1 : 1;
    }
    if (a->row_b != b->row_b) {
        return a->row_b > b->row_b ? -1 : 1;
    }
    if (a->start != b->start) {
        return a->start > b->start ? -1 : 1;
    }
    return 0;
}

static void sift_up(MatchHeap *heap, size_t index, const PbwtMatch *incoming) {
    /* Restore min-heap order after appending a new match at the last slot. */
    while (index > 0) {
        size_t parent = (index - 1) / 2;
        if (compare_matches(&heap->matches[index], &heap->matches[parent]) >= 0) {
            break;
        }
        PbwtMatch tmp = heap->matches[index];
        heap->matches[index] = heap->matches[parent];
        heap->matches[parent] = tmp;
        emit_heap_event(heap, HEAP_EVT_SIFT_UP_SWAP, incoming, index, parent);
        index = parent;
    }
}

static void sift_down(MatchHeap *heap, const PbwtMatch *incoming) {
    /* After replacing the root, swap it with its weaker child until heap order
     * is restored. */
    size_t index = 0;
    while (index < heap->count / 2) {
        size_t child = index * 2 + 1;
        size_t right = child + 1;
        if (right < heap->count &&
            compare_matches(&heap->matches[right], &heap->matches[child]) < 0) {
            child = right;
        }
        if (compare_matches(&heap->matches[index], &heap->matches[child]) <= 0) {
            break;
        }
        PbwtMatch tmp = heap->matches[index];
        heap->matches[index] = heap->matches[child];
        heap->matches[child] = tmp;
        emit_heap_event(heap, HEAP_EVT_SIFT_DOWN_SWAP, incoming, index, child);
        index = child;
    }
}

static bool grow_heap(MatchHeap *heap) {
    size_t max_capacity = SIZE_MAX / sizeof *heap->matches;
    if (heap->limit < max_capacity) {
        max_capacity = heap->limit;
    }
    if (heap->capacity == max_capacity) {
        return false;
    }

    size_t capacity = 1;
    if (heap->capacity > 0) {
        capacity = heap->capacity > max_capacity / 2 ? max_capacity : heap->capacity * 2;
    }
    PbwtMatch *matches = realloc(heap->matches, capacity * sizeof *matches);
    if (matches == NULL) {
        return false;
    }
    heap->matches = matches;
    heap->capacity = capacity;
    return true;
}

static bool collect_match(const PbwtMatch *match, void *context) {
    MatchHeap *heap = context;
    emit_heap_event(heap, HEAP_EVT_INCOMING, match, 0, 0);

    if (heap->count == heap->limit) {
        /* The heap is full. Ignore matches no better than its root; otherwise
         * replace the root and sift the new value down. */
        emit_heap_event(heap, HEAP_EVT_ROOT_COMPARE, match, 0, 0);
        if (compare_matches(match, &heap->matches[0]) > 0) {
            heap->matches[0] = *match;
            emit_heap_event(heap, HEAP_EVT_ROOT_REPLACE, match, 0, 0);
            sift_down(heap, match);
        } else {
            emit_heap_event(heap, HEAP_EVT_REJECT, match, 0, 0);
        }
        return true;
    }

    if (heap->count == heap->capacity && !grow_heap(heap)) {
        heap->allocation_failed = true;
        return false;
    }
    size_t index = heap->count++;
    heap->matches[index] = *match;
    emit_heap_event(heap, HEAP_EVT_INSERT, match, index, 0);
    sift_up(heap, index, match);
    return true;
}

PbwtStatus top_k_find_matches_traced(PbwtMatcher matcher, const HaplotypePanel *panel,
                                     size_t min_length, size_t k, PbwtMatchSink sink, void *context,
                                     HeapTraceSink trace_sink, void *trace_context) {
    if (matcher == NULL || panel == NULL || min_length == 0 || k == 0 || sink == NULL) {
        return PBWT_INVALID_INPUT;
    }

    MatchHeap heap = {
        .limit = k,
        .trace_sink = trace_sink,
        .trace_context = trace_context,
        .trace_active = trace_sink != NULL,
    };
    PbwtStatus status = matcher(panel, min_length, collect_match, &heap);
    if (heap.allocation_failed) {
        status = PBWT_OUT_OF_MEMORY;
    }
    if (status == PBWT_OK) {
        if (heap.count > 1) {
            qsort(heap.matches, heap.count, sizeof *heap.matches, compare_matches);
        }
        for (size_t i = heap.count; i > 0; i--) {
            emit_heap_event(&heap, HEAP_EVT_FINAL_POP, &heap.matches[i - 1], i - 1, 0);
            if (!sink(&heap.matches[i - 1], context)) {
                status = PBWT_STOPPED;
                break;
            }
        }
    }
    free(heap.matches);
    return status;
}

PbwtStatus top_k_find_matches(PbwtMatcher matcher, const HaplotypePanel *panel, size_t min_length,
                              size_t k, PbwtMatchSink sink, void *context) {
    return top_k_find_matches_traced(matcher, panel, min_length, k, sink, context, NULL, NULL);
}
