#define _POSIX_C_SOURCE 200809L

#include "studio_api_common.h"
#include "matching.h"
#include "panel.h"
#include "studio_json.h"

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

uint32_t lcg_next(uint32_t *state) {
    *state = UINT32_C(1664525) * *state + UINT32_C(1013904223);
    return *state >> 8;
}

double monotonic_ms(struct timespec a, struct timespec b) {
    return ((double)(b.tv_sec - a.tv_sec) * 1000.0) + ((double)(b.tv_nsec - a.tv_nsec) / 1000000.0);
}

int compare_doubles(const void *a, const void *b) {
    double da = *(const double *)a;
    double db = *(const double *)b;
    return (da > db) - (da < db);
}

int compare_matches(const void *left, const void *right) {
    const PbwtMatch *a = left;
    const PbwtMatch *b = right;
    if (a->row_a != b->row_a)
        return a->row_a < b->row_a ? -1 : 1;
    if (a->row_b != b->row_b)
        return a->row_b < b->row_b ? -1 : 1;
    if (a->start != b->start)
        return a->start < b->start ? -1 : 1;
    return (a->end > b->end) - (a->end < b->end);
}

PbwtStatus generate_panel_in_memory(size_t rows, size_t sites, uint32_t seed,
                                    size_t ancestors_count, size_t mutation_pct,
                                    HaplotypePanel *out_panel) {
    if (rows == 0 || sites == 0 || ancestors_count == 0 || ancestors_count > 64 ||
        mutation_pct > 100 || sites > SIZE_MAX / ancestors_count || rows > SIZE_MAX / sites) {
        return PBWT_INVALID_INPUT;
    }

    uint8_t *ancestors = malloc(ancestors_count * sites);
    uint8_t *alleles = malloc(rows * sites);
    if (ancestors == NULL || alleles == NULL) {
        free(ancestors);
        free(alleles);
        return PBWT_OUT_OF_MEMORY;
    }

    uint32_t state = seed;
    for (size_t i = 0; i < ancestors_count * sites; i++) {
        ancestors[i] = (uint8_t)(lcg_next(&state) % 2);
    }

    const size_t block_size = 64;
    for (size_t row = 0; row < rows; row++) {
        size_t ancestor = 0;
        for (size_t site = 0; site < sites; site++) {
            if (site % block_size == 0) {
                ancestor = (size_t)(lcg_next(&state) % ancestors_count);
            }
            uint8_t bit = ancestors[ancestor * sites + site];
            if ((size_t)(lcg_next(&state) % 100) < mutation_pct) {
                bit ^= 1;
            }
            alleles[site * rows + row] = bit;
        }
    }

    free(ancestors);
    out_panel->row_count = rows;
    out_panel->site_count = sites;
    out_panel->alleles = alleles;
    return PBWT_OK;
}

bool load_request_panel(const char *json, size_t len, HaplotypePanel *panel, const char **err_msg) {
    char *panel_text = NULL;
    size_t panel_len = 0;
    if (!studio_json_get_string(json, len, "panelText", &panel_text, &panel_len)) {
        *err_msg = "Missing or invalid 'panelText' string.";
        return false;
    }
    PbwtStatus status = panel_load_buffer(panel, panel_text, panel_len);
    free(panel_text);
    if (status != PBWT_OK) {
        *err_msg = status == PBWT_OUT_OF_MEMORY ? "Out of memory loading panel."
                                                : "Invalid panel format: expected 'M N' header "
                                                  "followed by M binary rows of length N.";
        return false;
    }
    return true;
}

void write_alleles_array(FILE *out, const HaplotypePanel *panel) {
    size_t total = panel->row_count * panel->site_count;
    fputc('[', out);
    for (size_t i = 0; i < total; i++) {
        if (i > 0)
            fputc(',', out);
        fprintf(out, "%u", (unsigned)panel->alleles[i]);
    }
    fputc(']', out);
}

void write_match_obj(FILE *out, const PbwtMatch *m) {
    fprintf(out, "{\"rowA\":%zu,\"rowB\":%zu,\"start\":%zu,\"end\":%zu,\"length\":%zu}", m->row_a,
            m->row_b, m->start, m->end, m->end - m->start);
}

void write_size_array(FILE *out, const size_t *arr, size_t count) {
    fputc('[', out);
    for (size_t i = 0; i < count; i++) {
        if (i > 0)
            fputc(',', out);
        fprintf(out, "%zu", arr[i]);
    }
    fputc(']', out);
}
