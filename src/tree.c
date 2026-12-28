#include "tree.h"
#include <stdlib.h>
#include <string.h>

typedef struct {
    double *values;
    size_t *longest_len;
    size_t rows;
    size_t sites;
} Distances;

static bool record_distance(const PbwtMatch *match, void *context) {
    Distances *distances = context;
    size_t len = match->end - match->start;
    double distance = 1.0 - (double)len / (double)distances->sites;
    size_t a = match->row_a;
    size_t b = match->row_b;
    size_t idx_ab = a * distances->rows + b;
    size_t idx_ba = b * distances->rows + a;
    if (distance < distances->values[idx_ab]) {
        distances->values[idx_ab] = distance;
        distances->values[idx_ba] = distance;
    }
    if (distances->longest_len != NULL && len > distances->longest_len[idx_ab]) {
        distances->longest_len[idx_ab] = len;
        distances->longest_len[idx_ba] = len;
    }
    return true;
}

static void cluster(Distances distances, size_t *active, TreeNode *nodes, TreeStepSink step_sink,
                    void *step_context) {
    size_t rows = distances.rows;
    for (size_t i = 0; i < rows; i++) {
        active[i] = i;
        nodes[i] = (TreeNode){.size = 1};
    }

    size_t step_num = 0;
    for (size_t id = rows; id < 2 * rows - 1; id++) {
        size_t left = 0;
        size_t right = 0;
        double closest = 2.0;
        for (size_t a = 0; a < rows; a++) {
            if (active[a] == SIZE_MAX) {
                continue;
            }
            for (size_t b = a + 1; b < rows; b++) {
                double distance = distances.values[a * rows + b];
                if (active[b] != SIZE_MAX && distance < closest) {
                    closest = distance;
                    left = a;
                    right = b;
                }
            }
        }

        size_t a = active[left];
        size_t b = active[right];
        size_t a_size = nodes[a].size;
        size_t b_size = nodes[b].size;
        nodes[id] = (TreeNode){a, b, a_size + b_size, closest};
        active[left] = id;
        active[right] = SIZE_MAX;

        for (size_t other = 0; other < rows; other++) {
            if (other == left || active[other] == SIZE_MAX) {
                continue;
            }
            double distance = (distances.values[left * rows + other] * (double)a_size +
                               distances.values[right * rows + other] * (double)b_size) /
                              (double)(a_size + b_size);
            distances.values[left * rows + other] = distance;
            distances.values[other * rows + left] = distance;
        }

        if (step_sink != NULL) {
            TreeClusterStep step = {
                .step = step_num++,
                .left_slot = left,
                .right_slot = right,
                .left_node_id = a,
                .right_node_id = b,
                .new_node_id = id,
                .distance = closest,
                .new_size = a_size + b_size,
                .active = active,
                .matrix = distances.values,
            };
            if (!step_sink(&step, step_context)) {
                step_sink = NULL;
            }
        }
    }
}

static bool print_node(FILE *output, const TreeNode *nodes, size_t id, size_t depth) {
    for (size_t i = 0; i < depth; i++) {
        if (fputs("  ", output) == EOF) {
            return false;
        }
    }
    TreeNode node = nodes[id];
    if (node.size == 1) {
        return fprintf(output, "row %zu\n", id) >= 0;
    }
    return fprintf(output, "merge %.6f (%zu rows)\n", node.distance, node.size) >= 0 &&
           print_node(output, nodes, node.left, depth + 1) &&
           print_node(output, nodes, node.right, depth + 1);
}

PbwtStatus haplotype_tree_compute_traced(const HaplotypePanel *panel, size_t start, size_t end,
                                         HaplotypeTreeData *out, TreeStepSink step_sink,
                                         void *step_context) {
    if (panel == NULL || panel->alleles == NULL || out == NULL || panel->row_count == 0 ||
        start >= end || end > panel->site_count ||
        panel->site_count > SIZE_MAX / panel->row_count) {
        return PBWT_INVALID_INPUT;
    }
    size_t rows = panel->row_count;
    if (rows > SIZE_MAX / sizeof(double) / rows || rows > SIZE_MAX / sizeof(size_t) / rows ||
        rows > SIZE_MAX / sizeof(TreeNode) / 2) {
        return PBWT_OUT_OF_MEMORY;
    }

    memset(out, 0, sizeof *out);
    out->rows = rows;
    out->start = start;
    out->end = end;

    double *values = malloc(rows * rows * sizeof *values);
    double *initial = malloc(rows * rows * sizeof *initial);
    size_t *longest = calloc(rows * rows, sizeof *longest);
    size_t *active = malloc(rows * sizeof *active);
    TreeNode *nodes = malloc((2 * rows - 1) * sizeof *nodes);

    PbwtStatus status = PBWT_OUT_OF_MEMORY;
    if (values != NULL && initial != NULL && longest != NULL && active != NULL && nodes != NULL) {
        for (size_t r = 0; r < rows; r++) {
            for (size_t c = 0; c < rows; c++) {
                values[r * rows + c] = (r == c) ? 0.0 : 1.0;
                if (r == c) {
                    longest[r * rows + c] = end - start;
                }
            }
        }
        HaplotypePanel window = {rows, end - start, panel->alleles + start * rows};
        Distances distances = {values, longest, rows, window.site_count};
        status = pbwt_find_matches(&window, 1, record_distance, &distances);
        if (status == PBWT_OK) {
            memcpy(initial, values, rows * rows * sizeof *initial);
            cluster(distances, active, nodes, step_sink, step_context);
            out->initial_distances = initial;
            out->longest_match_len = longest;
            out->nodes = nodes;
            initial = NULL;
            longest = NULL;
            nodes = NULL;
        }
    }

    free(values);
    free(initial);
    free(longest);
    free(active);
    free(nodes);
    return status;
}

void haplotype_tree_data_free(HaplotypeTreeData *data) {
    if (data == NULL) {
        return;
    }
    free(data->initial_distances);
    free(data->longest_match_len);
    free(data->nodes);
    memset(data, 0, sizeof *data);
}

PbwtStatus haplotype_tree_write(const HaplotypePanel *panel, size_t start, size_t end,
                                FILE *output) {
    if (panel == NULL || panel->alleles == NULL || output == NULL || panel->row_count == 0 ||
        start >= end || end > panel->site_count ||
        panel->site_count > SIZE_MAX / panel->row_count) {
        return PBWT_INVALID_INPUT;
    }
    size_t rows = panel->row_count;
    if (rows > SIZE_MAX / sizeof(double) / rows || rows > SIZE_MAX / sizeof(TreeNode) / 2) {
        return PBWT_OUT_OF_MEMORY;
    }

    double *values = malloc(rows * rows * sizeof *values);
    size_t *active = malloc(rows * sizeof *active);
    TreeNode *nodes = malloc((2 * rows - 1) * sizeof *nodes);
    PbwtStatus status = PBWT_OUT_OF_MEMORY;
    if (values != NULL && active != NULL && nodes != NULL) {
        for (size_t i = 0; i < rows * rows; i++) {
            values[i] = 1.0;
        }
        HaplotypePanel window = {rows, end - start, panel->alleles + start * rows};
        Distances distances = {values, NULL, rows, window.site_count};
        status = pbwt_find_matches(&window, 1, record_distance, &distances);
        if (status == PBWT_OK) {
            cluster(distances, active, nodes, NULL, NULL);
            if (fprintf(output,
                        "Haplotype similarity in markers [%zu, %zu)\n"
                        "Distance = 1 - longest exact run / window length\n",
                        start, end) < 0 ||
                !print_node(output, nodes, 2 * rows - 2, 0)) {
                status = PBWT_IO_ERROR;
            }
        }
    }
    free(values);
    free(active);
    free(nodes);
    return status;
}
