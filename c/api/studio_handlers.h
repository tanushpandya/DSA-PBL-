#ifndef PBWT_STUDIO_HANDLERS_H
#define PBWT_STUDIO_HANDLERS_H
#include <stddef.h>
int studio_handle_validate(const char *json, size_t len);
int studio_handle_generate(const char *json, size_t len);
int studio_handle_pbwt_trace(const char *json, size_t len);
int studio_handle_matches(const char *json, size_t len);
int studio_handle_top_k(const char *json, size_t len);
int studio_handle_nearest(const char *json, size_t len);
int studio_handle_tree(const char *json, size_t len);
int studio_handle_benchmark(const char *json, size_t len);
#endif
