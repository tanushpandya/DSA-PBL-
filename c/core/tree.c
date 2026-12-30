#include "tree.h"
#include <stdlib.h>
#include <string.h>

typedef struct {
    uint64_t hash;
    size_t row;
} RowHashSlot;

/* Hash rows to group identical sequences in the selected marker window.
 * Collisions use linear probing, then an allele-by-allele comparison confirms
 * that two rows really are equal. SIZE_MAX marks an unused table slot. */
static bool build_duplicate_index(const HaplotypePanel *panel, size_t start, size_t end,
                                  size_t **out_representatives) {
    size_t rows = panel->row_count;
    if (rows > SIZE_MAX / 2)
        return false;
    size_t capacity = 1;
    while (capacity < rows * 2) {
        if (capacity > SIZE_MAX / 2)
            return false;
        capacity *= 2;
    }
    if (capacity > SIZE_MAX / sizeof(RowHashSlot))
        return false;
    RowHashSlot *slots = malloc(capacity * sizeof *slots);
    size_t *representatives = malloc(rows * sizeof *representatives);
    if (slots == NULL || representatives == NULL) {
        free(slots);
        free(representatives);
        return false;
    }
    for (size_t i = 0; i < capacity; i++)
        slots[i].row = SIZE_MAX;
    for (size_t row = 0; row < rows; row++) {
        /* FNV-1a: xor each byte into the hash, then multiply by its prime. */
        uint64_t hash = UINT64_C(1469598103934665603);
        for (size_t site = start; site < end; site++) {
            hash ^= panel->alleles[site * rows + row];
            hash *= UINT64_C(1099511628211);
        }
        size_t slot = (size_t)hash & (capacity - 1);
        while (slots[slot].row != SIZE_MAX) {
            size_t prior = slots[slot].row;
            if (slots[slot].hash == hash) {
                size_t site = start;
                while (site < end &&
                       panel->alleles[site * rows + row] == panel->alleles[site * rows + prior])
                    site++;
                if (site == end)
                    break;
            }
            slot = (slot + 1) & (capacity - 1);
        }
        if (slots[slot].row == SIZE_MAX) {
            slots[slot].hash = hash;
            slots[slot].row = row;
        }
        representatives[row] = slots[slot].row;
    }
    free(slots);
    *out_representatives = representatives;
    return true;
}

typedef struct {
    double *values;
    size_t *longest_len;
    size_t rows;
    size_t sites;
} Distances;

/* Each match updates the pair's distance if it is the longest run seen.
 * Initial distance is 1; a full-window match has distance 0. */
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
        /* Find the closest pair of active clusters. active[slot] is either a
         * TreeNode ID or SIZE_MAX when that slot has been merged away. */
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

        /* Average-linkage distance is weighted by each child's row count. */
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
    if (!build_duplicate_index(panel, start, end, &out->duplicate_representatives)) {
        haplotype_tree_data_free(out);
        return PBWT_OUT_OF_MEMORY;
    }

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
    if (status != PBWT_OK)
        haplotype_tree_data_free(out);
    return status;
}

void haplotype_tree_data_free(HaplotypeTreeData *data) {
    if (data == NULL) {
        return;
    }
    free(data->initial_distances);
    free(data->longest_match_len);
    free(data->nodes);
    free(data->graph.offsets);
    free(data->graph.neighbors);
    free(data->duplicate_representatives);
    memset(data, 0, sizeof *data);
}

PbwtStatus haplotype_similarity_graph(const double *distances, size_t rows, double max_distance,
                                      SimilarityGraph *out) {
    if (distances == NULL || rows == 0 || out == NULL || rows > SIZE_MAX / rows ||
        max_distance < 0.0 || max_distance > 1.0 || rows == SIZE_MAX ||
        rows > SIZE_MAX / sizeof(size_t) - 1) {
        return PBWT_INVALID_INPUT;
    }
    memset(out, 0, sizeof *out);
    size_t *offsets = calloc(rows + 1, sizeof *offsets);
    if (offsets == NULL)
        return PBWT_OUT_OF_MEMORY;
    /* CSR needs each row's degree prefix before we can fill its neighbor
     * range, so first count edges, then write the neighbor array. */
    size_t edges = 0;
    for (size_t a = 0; a < rows; a++) {
        for (size_t b = 0; b < rows; b++) {
            if (a != b && distances[a * rows + b] <= max_distance) {
                if (edges == SIZE_MAX) {
                    free(offsets);
                    return PBWT_OUT_OF_MEMORY;
                }
                edges++;
            }
        }
        offsets[a + 1] = edges;
    }
    if (edges > SIZE_MAX / sizeof(size_t)) {
        free(offsets);
        return PBWT_OUT_OF_MEMORY;
    }
    size_t *neighbors = edges == 0 ? NULL : malloc(edges * sizeof *neighbors);
    if (edges != 0 && neighbors == NULL) {
        free(offsets);
        return PBWT_OUT_OF_MEMORY;
    }
    size_t at = 0;
    for (size_t a = 0; a < rows; a++) {
        for (size_t b = 0; b < rows; b++) {
            if (a != b && distances[a * rows + b] <= max_distance)
                neighbors[at++] = b;
        }
    }
    out->edge_count = edges;
    out->offsets = offsets;
    out->neighbors = neighbors;
    return PBWT_OK;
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
