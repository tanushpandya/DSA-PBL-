#ifndef PBWT_STUDIO_JSON_H
#define PBWT_STUDIO_JSON_H

#include <stdbool.h>
#include <stddef.h>
#include <stdio.h>

/* Read all bytes from stdin up to max_bytes. Returns NULL on error or overflow. */
char *studio_read_stdin(size_t max_bytes, size_t *out_len);

/* Extract a newly allocated unescaped string value for a top-level JSON key. */
bool studio_json_get_string(const char *json, size_t len, const char *key, char **out_str,
                            size_t *out_len);

/* Extract an unsigned integer for a top-level JSON key. Returns false if malformed. */
bool studio_json_get_size(const char *json, size_t len, const char *key, size_t default_val,
                          bool required, size_t *out_val);

/* Extract a boolean for a top-level JSON key. */
bool studio_json_get_bool(const char *json, size_t len, const char *key, bool default_val);

/* Write a JSON-escaped string including surrounding double quotes. */
void studio_json_write_string(FILE *out, const char *str);

/* Write a simple JSON error response: {"ok":false,"error":"..."}. */
void studio_json_write_error(FILE *out, const char *message);

#endif
