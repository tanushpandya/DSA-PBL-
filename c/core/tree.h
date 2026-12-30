#ifndef PBWT_TREE_H
#define PBWT_TREE_H

#include "matching.h"

typedef struct {
    /* Leaf ids are 0..rows-1; each merge creates the next id. */
    size_t left;
    size_t right;
    size_t size;
    double distance;
} TreeNode;

typedef struct {
    size_t edge_count;
    size_t *offsets; /* Neighbors of row r are neighbors[offsets[r]..offsets[r + 1]). */
    size_t *neighbors;
} SimilarityGraph;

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
    SimilarityGraph graph;
    size_t *duplicate_representatives; /* hash-indexed identical rows in the selected window */
} HaplotypeTreeData;

/* Build and write an average-linkage tree using markers in [start, end). */
PbwtStatus haplotype_tree_write(const HaplotypePanel *panel, size_t start, size_t end,
                                FILE *output);

/*
 * Fill out with pair distances, longest runs, merge nodes, graph, and duplicate-row lookup.
 * The caller starts with an empty output and releases its buffers with haplotype_tree_data_free().
 */
PbwtStatus haplotype_tree_compute_traced(const HaplotypePanel *panel, size_t start, size_t end,
                                         HaplotypeTreeData *out, TreeStepSink step_sink,
                                         void *step_context);

/* Build an undirected CSR adjacency list for pairs at distance <= max_distance. */
PbwtStatus haplotype_similarity_graph(const double *distances, size_t rows, double max_distance,
                                      SimilarityGraph *out);

/* Release buffers allocated by haplotype_tree_compute_traced. */
void haplotype_tree_data_free(HaplotypeTreeData *data);

#endif
