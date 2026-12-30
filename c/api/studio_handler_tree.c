#include "studio_api_common.h"
#include "studio_json.h"
#include "tree.h"
#include <stdlib.h>
#include <string.h>

/* -------------------------------------------------------------------------
 * Action: tree
 * ------------------------------------------------------------------------- */
typedef struct {
    size_t rows;
    bool first;
} TreeStepJsonCtx;

static bool write_tree_step_json(const TreeClusterStep *s, void *context) {
    TreeStepJsonCtx *ctx = context;
    if (!ctx->first)
        fputc(',', stdout);
    ctx->first = false;
    fprintf(stdout,
            "{\"step\":%zu,\"leftSlot\":%zu,\"rightSlot\":%zu,"
            "\"leftNodeId\":%zu,\"rightNodeId\":%zu,\"newNodeId\":%zu,"
            "\"distance\":%.6f,\"newSize\":%zu,\"active\":[",
            s->step, s->left_slot, s->right_slot, s->left_node_id, s->right_node_id, s->new_node_id,
            s->distance, s->new_size);
    for (size_t i = 0; i < ctx->rows; i++) {
        if (i > 0)
            fputc(',', stdout);
        if (s->active[i] == SIZE_MAX) {
            fputs("null", stdout);
        } else {
            fprintf(stdout, "%zu", s->active[i]);
        }
    }
    fputs("],\"matrix\":[", stdout);
    for (size_t i = 0; i < ctx->rows * ctx->rows; i++) {
        if (i > 0)
            fputc(',', stdout);
        fprintf(stdout, "%.6f", s->matrix[i]);
    }
    fputs("]}", stdout);
    return true;
}

int studio_handle_tree(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    const char *err = NULL;
    if (!load_request_panel(json, len, &panel, &err)) {
        studio_json_write_error(stdout, err);
        return 0;
    }

    size_t rows = panel.row_count;
    if (rows > MAX_TREE_ROWS) {
        free(panel.alleles);
        studio_json_write_error(stdout, "Similarity Tree clustering has O(M^2) memory and O(M^3) "
                                        "time; visualization is capped at M <= 64 haplotypes.");
        return 0;
    }

    size_t start = 0, end = panel.site_count;
    size_t graph_threshold_milli = 250;
    if (!studio_json_get_size(json, len, "start", 0, false, &start) ||
        !studio_json_get_size(json, len, "end", panel.site_count, false, &end) ||
        !studio_json_get_size(json, len, "graphThresholdMilli", 250, false,
                              &graph_threshold_milli) ||
        graph_threshold_milli > 1000 || start >= end || end > panel.site_count) {
        free(panel.alleles);
        studio_json_write_error(stdout,
                                "Invalid marker window: require 0 <= start < end <= siteCount.");
        return 0;
    }

    /* Stream mergeSteps directly during clustering, then write initial matrices and nodes */
    printf("{\"ok\":true,\"rows\":%zu,\"start\":%zu,\"end\":%zu,\"windowLength\":%zu,"
           "\"mergeSteps\":[",
           rows, start, end, end - start);

    HaplotypeTreeData tree_data = {0};
    TreeStepJsonCtx step_ctx = {.rows = rows, .first = true};
    PbwtStatus status = haplotype_tree_compute_traced(&panel, start, end, &tree_data,
                                                      write_tree_step_json, &step_ctx);
    if (status != PBWT_OK) {
        haplotype_tree_data_free(&tree_data);
        free(panel.alleles);
        /* Reset impossible mid-line, emit closing error flag? Actually rows <= 64 & valid bounds
         * means only OOM could fail */
        fputs("],\"error\":\"Tree computation failed.\"}\n", stdout);
        return 0;
    }

    fputs("],\"initialDistances\":[", stdout);
    for (size_t i = 0; i < rows * rows; i++) {
        if (i > 0)
            fputc(',', stdout);
        fprintf(stdout, "%.6f", tree_data.initial_distances[i]);
    }
    fputs("],\"longestMatchLens\":[", stdout);
    for (size_t i = 0; i < rows * rows; i++) {
        if (i > 0)
            fputc(',', stdout);
        fprintf(stdout, "%zu", tree_data.longest_match_len[i]);
    }
    fputs("],\"nodes\":[", stdout);
    size_t total_nodes = 2 * rows - 1;
    for (size_t i = 0; i < total_nodes; i++) {
        const TreeNode *n = &tree_data.nodes[i];
        if (i > 0)
            fputc(',', stdout);
        fprintf(stdout, "{\"id\":%zu,\"left\":%zu,\"right\":%zu,\"size\":%zu,\"distance\":%.6f}", i,
                n->left, n->right, n->size, n->distance);
    }
    printf("],\"duplicateRepresentatives\":[");
    for (size_t i = 0; i < rows; i++) {
        if (i > 0)
            fputc(',', stdout);
        fprintf(stdout, "%zu", tree_data.duplicate_representatives[i]);
    }
    double graph_threshold = (double)graph_threshold_milli / 1000.0;
    SimilarityGraph graph = {0};
    if (haplotype_similarity_graph(tree_data.initial_distances, rows, graph_threshold, &graph) !=
        PBWT_OK) {
        haplotype_tree_data_free(&tree_data);
        free(panel.alleles);
        studio_json_write_error(stdout, "Similarity graph construction failed.");
        return 0;
    }
    printf("],\"graphThreshold\":%.6f,\"adjacencyOffsets\":[", graph_threshold);
    for (size_t i = 0; i <= rows; i++) {
        if (i > 0)
            fputc(',', stdout);
        fprintf(stdout, "%zu", graph.offsets[i]);
    }
    fputs("],\"adjacency\":[", stdout);
    for (size_t i = 0; i < graph.edge_count; i++) {
        if (i > 0)
            fputc(',', stdout);
        fprintf(stdout, "%zu", graph.neighbors[i]);
    }
    fputs("]}\n", stdout);
    free(graph.offsets);
    free(graph.neighbors);

    haplotype_tree_data_free(&tree_data);
    free(panel.alleles);
    return 0;
}
