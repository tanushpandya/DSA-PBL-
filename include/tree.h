#ifndef PBWT_TREE_H
#define PBWT_TREE_H

#include "pbwt.h"

typedef struct {
    size_t left;
    size_t right;
    size_t size;
    double distance;
} TreeNode;

typedef struct {
    size_t step;
    size_t left_slot;
    size_t right_slot;
    size_t left_node_id;
    size_t right_node_id;
    size_t new_node_id;
    double distance;
    size_t new_size;
    const size_t *active;
    const double *matrix;
} TreeClusterStep;

typedef bool (*TreeStepSink)(const TreeClusterStep *step, void *context);

typedef struct {
    size_t rows;
    size_t start;
    size_t end;
    double *initial_distances;
    size_t *longest_match_len;
    TreeNode *nodes;
} HaplotypeTreeData;

/* Render an average-linkage tree using markers in [start, end). */
PbwtStatus haplotype_tree_write(const HaplotypePanel *panel, size_t start, size_t end,
                                FILE *output);

/* Compute the distance matrix, longest runs, TreeNode array, and optional clustering steps. */
PbwtStatus haplotype_tree_compute_traced(const HaplotypePanel *panel, size_t start, size_t end,
                                         HaplotypeTreeData *out, TreeStepSink step_sink,
                                         void *step_context);

/* Release buffers allocated by haplotype_tree_compute_traced. */
void haplotype_tree_data_free(HaplotypeTreeData *data);

#endif
