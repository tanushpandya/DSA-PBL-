#include "studio_api_common.h"
#include "studio_handlers.h"
#include "studio_json.h"
#include <stdlib.h>
#include <string.h>

int main(void) {
    size_t len = 0;
    char *json = studio_read_stdin(MAX_STDIN_BYTES, &len);
    if (json == NULL) {
        studio_json_write_error(stdout,
                                "Failed to read request JSON or input exceeded 64 MB limit.");
        return 0;
    }

    char *action = NULL;
    if (!studio_json_get_string(json, len, "action", &action, NULL)) {
        free(json);
        studio_json_write_error(stdout, "Missing 'action' field in request.");
        return 0;
    }

    int rc = 0;
    if (strcmp(action, "validate") == 0) {
        rc = studio_handle_validate(json, len);
    } else if (strcmp(action, "generate") == 0) {
        rc = studio_handle_generate(json, len);
    } else if (strcmp(action, "pbwt_trace") == 0) {
        rc = studio_handle_pbwt_trace(json, len);
    } else if (strcmp(action, "matches") == 0) {
        rc = studio_handle_matches(json, len);
    } else if (strcmp(action, "top_k") == 0) {
        rc = studio_handle_top_k(json, len);
    } else if (strcmp(action, "nearest") == 0) {
        rc = studio_handle_nearest(json, len);
    } else if (strcmp(action, "tree") == 0) {
        rc = studio_handle_tree(json, len);
    } else if (strcmp(action, "benchmark") == 0) {
        rc = studio_handle_benchmark(json, len);
    } else {
        studio_json_write_error(stdout, "Unknown action.");
    }

    free(action);
    free(json);
    return rc;
}
