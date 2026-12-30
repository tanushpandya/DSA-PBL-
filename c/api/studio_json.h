#ifndef PBWT_STUDIO_JSON_H
#define PBWT_STUDIO_JSON_H

#include <stdbool.h>
#include <stddef.h>
#include <stdio.h>

/* Read all bytes from stdin up to max_bytes. Returns NULL on error or overflow. */
char *studio_read_stdin(size_t max_bytes, size_t *out_len);

/* Extract a newly allocated string for a top-level key; caller releases it with free(). */
bool studio_json_get_string(const char *json, size_t len, const char *key, char **out_str,
                            size_t *out_len);

/* Read an unsigned integer. A missing optional key gets default_val. */
bool studio_json_get_size(const char *json, size_t len, const char *key, size_t default_val,
                          bool required, size_t *out_val);

/* Read a boolean. Missing or malformed values return default_val. */
bool studio_json_get_bool(const char *json, size_t len, const char *key, bool default_val);

/* Write a JSON-escaped string including surrounding double quotes. */
void studio_json_write_string(FILE *out, const char *str);

/* Write a simple JSON error response: {"ok":false,"error":"..."}. */
void studio_json_write_error(FILE *out, const char *message);

#endif
