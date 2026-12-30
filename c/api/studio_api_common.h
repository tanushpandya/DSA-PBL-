#ifndef PBWT_STUDIO_API_COMMON_H
#define PBWT_STUDIO_API_COMMON_H
#include "matching.h"
#include "panel.h"
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <time.h>
enum {
    MAX_STDIN_BYTES = 64u * 1024u * 1024u,
    MAX_ALLELES_JSON = 131072u,
    MAX_TEXT_JSON = 524288u,
    MAX_TRACE_ROWS = 128u,
    MAX_TRACE_WINDOW = 64u,
    MAX_TREE_ROWS = 64u,
    MAX_EXACT_VERIFY_MATCHES = 100000u
};
uint32_t lcg_next(uint32_t *state);
double monotonic_ms(struct timespec a, struct timespec b);
int compare_doubles(const void *a, const void *b);
int compare_matches(const void *left, const void *right);
PbwtStatus generate_panel_in_memory(size_t rows, size_t sites, uint32_t seed,
                                    size_t ancestors_count, size_t mutation_pct,
                                    HaplotypePanel *out_panel);
bool load_request_panel(const char *json, size_t len, HaplotypePanel *panel, const char **err_msg);
void write_alleles_array(FILE *out, const HaplotypePanel *panel);
void write_match_obj(FILE *out, const PbwtMatch *match);
void write_size_array(FILE *out, const size_t *values, size_t count);
#endif
