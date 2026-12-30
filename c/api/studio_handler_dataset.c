#include "studio_api_common.h"
#include "studio_json.h"
#include <stdlib.h>
#include <string.h>

/* -------------------------------------------------------------------------
 * Action: validate
 * ------------------------------------------------------------------------- */
int studio_handle_validate(const char *json, size_t len) {
    HaplotypePanel panel = {0};
    const char *err = NULL;
    if (!load_request_panel(json, len, &panel, &err)) {
        studio_json_write_error(stdout, err);
        return 0;
    }

    size_t total = panel.row_count * panel.site_count;
    bool include_alleles = total <= MAX_ALLELES_JSON;
    printf("{\"ok\":true,\"rowCount\":%zu,\"siteCount\":%zu,\"totalCells\":%zu,"
           "\"allelesIncluded\":%s",
           panel.row_count, panel.site_count, total, include_alleles ? "true" : "false");
    if (include_alleles) {
        fputs(",\"alleles\":", stdout);
        write_alleles_array(stdout, &panel);
    }
    fputs("}\n", stdout);
    free(panel.alleles);
    return 0;
}

/* -------------------------------------------------------------------------
 * Action: generate
 * ------------------------------------------------------------------------- */
int studio_handle_generate(const char *json, size_t len) {
    size_t rows = 0, sites = 0, seed = 2014, ancestors = 8, mut_pct = 2;
    if (!studio_json_get_size(json, len, "rows", 0, true, &rows) ||
        !studio_json_get_size(json, len, "sites", 0, true, &sites) ||
        !studio_json_get_size(json, len, "seed", 2014, false, &seed) ||
        !studio_json_get_size(json, len, "ancestors", 8, false, &ancestors) ||
        !studio_json_get_size(json, len, "mutationPercent", 2, false, &mut_pct)) {
        studio_json_write_error(stdout, "Invalid numeric parameters for synthetic generator.");
        return 0;
    }
    if (rows == 0 || sites == 0 || rows > 100000 || sites > 10000 || rows > 5000000 / sites ||
        seed > UINT32_MAX || ancestors == 0 || ancestors > 64 || mut_pct > 100) {
        studio_json_write_error(stdout,
                                "Generator limits exceeded (rows 1..100000, sites 1..10000, cells "
                                "<= 5M, ancestors 1..64, mutationPercent 0..100).");
        return 0;
    }

    HaplotypePanel panel = {0};
    PbwtStatus status =
        generate_panel_in_memory(rows, sites, (uint32_t)seed, ancestors, mut_pct, &panel);
    if (status != PBWT_OK) {
        studio_json_write_error(stdout, "Synthetic panel generation failed.");
        return 0;
    }

    size_t total = rows * sites;
    bool include_alleles = total <= MAX_ALLELES_JSON;
    bool include_text = total <= MAX_TEXT_JSON;

    printf("{\"ok\":true,\"rowCount\":%zu,\"siteCount\":%zu,\"seed\":%zu,"
           "\"ancestors\":%zu,\"mutationPercent\":%zu,"
           "\"allelesIncluded\":%s,\"panelTextIncluded\":%s",
           rows, sites, seed, ancestors, mut_pct, include_alleles ? "true" : "false",
           include_text ? "true" : "false");

    if (include_alleles) {
        fputs(",\"alleles\":", stdout);
        write_alleles_array(stdout, &panel);
    }
    if (include_text) {
        fputs(",\"panelText\":\"", stdout);
        fprintf(stdout, "%zu %zu\\n", rows, sites);
        for (size_t r = 0; r < rows; r++) {
            for (size_t s = 0; s < sites; s++) {
                fputc('0' + panel.alleles[s * rows + r], stdout);
            }
            fputs("\\n", stdout);
        }
        fputc('"', stdout);
    }
    fputs("}\n", stdout);
    free(panel.alleles);
    return 0;
}
