#define _POSIX_C_SOURCE 200809L
#include "matching.h"
#include "studio_api_common.h"
#include "studio_json.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

/* -------------------------------------------------------------------------
 * Action: benchmark
 * ------------------------------------------------------------------------- */
typedef struct {
    PbwtMatch *items;
    size_t count;
    size_t cap;
    bool overflow;
} VerifyList;

static bool bench_count_sink(const PbwtMatch *m, void *ctx) {
    (void)m;
    size_t *c = ctx;
    (*c)++;
    return true;
}

static bool bench_collect_sink(const PbwtMatch *m, void *ctx) {
    VerifyList *list = ctx;
    if (list->count >= list->cap) {
        list->overflow = true;
        return false;
    }
    list->items[list->count++] = *m;
    return true;
}

int studio_handle_benchmark(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    bool use_active_panel = studio_json_get_bool(json, len, "usePanelText", false);
    size_t min_len = 16, reps = 3, seed = 2014, ancestors = 8, mut_pct = 2;

    if (!studio_json_get_size(json, len, "minLength", 16, false, &min_len) || min_len == 0 ||
        !studio_json_get_size(json, len, "repetitions", 3, false, &reps) || reps == 0 ||
        reps > 10) {
        studio_json_write_error(
            stdout, "Invalid benchmark parameters (minLength >= 1, repetitions 1..10).");
        return 0;
    }

    if (use_active_panel) {
        const char *err = NULL;
        if (!load_request_panel(json, len, &panel, &err)) {
            studio_json_write_error(stdout, err);
            return 0;
        }
    } else {
        size_t rows = 500, sites = 64;
        if (!studio_json_get_size(json, len, "rows", 500, false, &rows) ||
            !studio_json_get_size(json, len, "sites", 64, false, &sites) ||
            !studio_json_get_size(json, len, "seed", 2014, false, &seed) ||
            !studio_json_get_size(json, len, "ancestors", 8, false, &ancestors) ||
            !studio_json_get_size(json, len, "mutationPercent", 2, false, &mut_pct) || rows == 0 ||
            sites == 0 || rows > 10000 || sites > 2048 || rows > 2000000 / sites ||
            seed > UINT32_MAX || ancestors == 0 || ancestors > 64 || mut_pct > 100) {
            studio_json_write_error(
                stdout, "Benchmark limits exceeded (rows 1..10000, sites 1..2048, cells <= 2M).");
            return 0;
        }
        if (generate_panel_in_memory(rows, sites, (uint32_t)seed, ancestors, mut_pct, &panel) !=
            PBWT_OK) {
            studio_json_write_error(stdout, "Failed to allocate synthetic benchmark panel.");
            return 0;
        }
    }

    double pbwt_ms[10] = {0};
    double brute_ms[10] = {0};
    double pbwt_sorted[10] = {0};
    double brute_sorted[10] = {0};
    size_t pbwt_count = 0;
    size_t brute_count = 0;
    bool run_brute =
        ((double)panel.row_count * (double)panel.row_count * (double)panel.site_count) <= 2.5e9;

    for (size_t r = 0; r < reps; r++) {
        size_t c1 = 0;
        struct timespec t0, t1;
        clock_gettime(CLOCK_MONOTONIC, &t0);
        PbwtStatus s1 = pbwt_find_matches(&panel, min_len, bench_count_sink, &c1);
        clock_gettime(CLOCK_MONOTONIC, &t1);
        if (s1 != PBWT_OK) {
            free(panel.alleles);
            studio_json_write_error(stdout, "PBWT benchmark run failed.");
            return 0;
        }
        pbwt_ms[r] = monotonic_ms(t0, t1);
        pbwt_sorted[r] = pbwt_ms[r];
        pbwt_count = c1;

        if (run_brute) {
            size_t c2 = 0;
            clock_gettime(CLOCK_MONOTONIC, &t0);
            PbwtStatus s2 = brute_force_find_matches(&panel, min_len, bench_count_sink, &c2);
            clock_gettime(CLOCK_MONOTONIC, &t1);
            if (s2 != PBWT_OK) {
                free(panel.alleles);
                studio_json_write_error(stdout, "Brute-force benchmark run failed.");
                return 0;
            }
            brute_ms[r] = monotonic_ms(t0, t1);
            brute_sorted[r] = brute_ms[r];
            brute_count = c2;
        }
    }

    /* Instrumented single pass for exact operation counters */
    size_t brute_comparisons = 0;
    if (run_brute) {
        size_t dummy = 0;
        brute_force_find_matches_counted(&panel, min_len, bench_count_sink, &dummy,
                                         &brute_comparisons);
    }

    /* Correctness verification */
    bool verified = false;
    const char *verify_mode = "skipped_brute";
    if (run_brute) {
        if (pbwt_count <= MAX_EXACT_VERIFY_MATCHES && brute_count == pbwt_count) {
            verify_mode = "exact_sorted_records";
            if (pbwt_count == 0) {
                verified = true;
            } else {
                PbwtMatch *a1 = malloc(pbwt_count * sizeof *a1);
                PbwtMatch *a2 = malloc(pbwt_count * sizeof *a2);
                if (a1 != NULL && a2 != NULL) {
                    VerifyList l1 = {.items = a1, .cap = pbwt_count};
                    VerifyList l2 = {.items = a2, .cap = pbwt_count};
                    if (pbwt_find_matches(&panel, min_len, bench_collect_sink, &l1) == PBWT_OK &&
                        brute_force_find_matches(&panel, min_len, bench_collect_sink, &l2) ==
                            PBWT_OK &&
                        l1.count == l2.count && !l1.overflow && !l2.overflow) {
                        qsort(a1, l1.count, sizeof *a1, compare_matches);
                        qsort(a2, l2.count, sizeof *a2, compare_matches);
                        verified = true;
                        for (size_t i = 0; i < l1.count; i++) {
                            if (compare_matches(&a1[i], &a2[i]) != 0) {
                                verified = false;
                                break;
                            }
                        }
                    }
                }
                free(a1);
                free(a2);
            }
        } else {
            verify_mode = "match_count";
            verified = (pbwt_count == brute_count);
        }
    }

    qsort(pbwt_sorted, reps, sizeof(double), compare_doubles);
    double pbwt_median = pbwt_sorted[reps / 2];
    double pbwt_min = pbwt_sorted[0];
    double pbwt_max = pbwt_sorted[reps - 1];

    double brute_median = 0.0, brute_min = 0.0, brute_max = 0.0, speedup = 0.0;
    if (run_brute) {
        qsort(brute_sorted, reps, sizeof(double), compare_doubles);
        brute_median = brute_sorted[reps / 2];
        brute_min = brute_sorted[0];
        brute_max = brute_sorted[reps - 1];
        if (pbwt_median > 0.0) {
            speedup = brute_median / pbwt_median;
        }
    }

    size_t col_updates = panel.site_count;
    size_t order_writes = panel.row_count * panel.site_count;
    size_t div_writes = panel.row_count * panel.site_count;

    printf(
        "{\"ok\":true,\"rows\":%zu,\"sites\":%zu,\"minLength\":%zu,\"repetitions\":%zu,"
        "\"matchCount\":%zu,\"bruteRan\":%s,\"correctnessVerified\":%s,\"verificationMode\":\"%s\","
        "\"pbwtMedianMs\":%.6f,\"pbwtMinMs\":%.6f,\"pbwtMaxMs\":%.6f,"
        "\"bruteMedianMs\":%.6f,\"bruteMinMs\":%.6f,\"bruteMaxMs\":%.6f,\"speedup\":%.3f,"
        "\"counters\":{\"bruteComparisons\":%zu,\"pbwtColumnUpdates\":%zu,"
        "\"pbwtOrderWrites\":%zu,\"pbwtDivergenceWrites\":%zu,\"emittedMatches\":%zu},"
        "\"pbwtRunsMs\":[",
        panel.row_count, panel.site_count, min_len, reps, pbwt_count, run_brute ? "true" : "false",
        verified ? "true" : "false", verify_mode, pbwt_median, pbwt_min, pbwt_max, brute_median,
        brute_min, brute_max, speedup, brute_comparisons, col_updates, order_writes, div_writes,
        pbwt_count);

    for (size_t r = 0; r < reps; r++) {
        if (r > 0)
            fputc(',', stdout);
        fprintf(stdout, "%.6f", pbwt_ms[r]);
    }
    fputs("],\"bruteRunsMs\":[", stdout);
    if (run_brute) {
        for (size_t r = 0; r < reps; r++) {
            if (r > 0)
                fputc(',', stdout);
            fprintf(stdout, "%.6f", brute_ms[r]);
        }
    }
    fputs("]}\n", stdout);

    free(panel.alleles);
    return 0;
}
