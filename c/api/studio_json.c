#include "studio_json.h"
#include <ctype.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/*
 * Small JSON reader for the command-line API. Keeping it here avoids a
 * third-party dependency. Requests only need simple top-level fields, so this
 * reader handles strings, unsigned integers, and booleans, and skips other
 * values while looking for a field.
 */
char *studio_read_stdin(size_t max_bytes, size_t *out_len) {
    size_t cap = 4096;
    size_t len = 0;
    char *buf = malloc(cap + 1);
    if (buf == NULL) {
        return NULL;
    }

    int ch;
    while ((ch = getchar()) != EOF) {
        if (len >= max_bytes) {
            free(buf);
            return NULL;
        }
        if (len == cap) {
            size_t next_cap = cap > max_bytes / 2 ? max_bytes : cap * 2;
            char *next_buf = realloc(buf, next_cap + 1);
            if (next_buf == NULL) {
                free(buf);
                return NULL;
            }
            buf = next_buf;
            cap = next_cap;
        }
        buf[len++] = (char)ch;
    }
    buf[len] = '\0';
    if (out_len != NULL) {
        *out_len = len;
    }
    return buf;
}

static size_t skip_ws(const char *s, size_t len, size_t pos) {
    while (pos < len && (s[pos] == ' ' || s[pos] == '\t' || s[pos] == '\r' || s[pos] == '\n')) {
        pos++;
    }
    return pos;
}

static int hex_val(char c) {
    if (c >= '0' && c <= '9')
        return c - '0';
    if (c >= 'a' && c <= 'f')
        return c - 'a' + 10;
    if (c >= 'A' && c <= 'F')
        return c - 'A' + 10;
    return -1;
}

static bool parse_json_string(const char *s, size_t len, size_t *pos, char **out_str,
                              size_t *out_len) {
    size_t p = *pos;
    if (p >= len || s[p] != '"') {
        return false;
    }
    p++;

    size_t cap = 64;
    size_t olen = 0;
    char *buf = malloc(cap);
    if (buf == NULL) {
        return false;
    }

    while (p < len) {
        char c = s[p++];
        if (c == '"') {
            buf[olen] = '\0';
            *pos = p;
            if (out_str != NULL) {
                *out_str = buf;
            } else {
                free(buf);
            }
            if (out_len != NULL) {
                *out_len = olen;
            }
            return true;
        }
        if ((unsigned char)c < 0x20) {
            free(buf);
            return false;
        }
        if (c == '\\') {
            if (p >= len) {
                free(buf);
                return false;
            }
            char esc = s[p++];
            switch (esc) {
            case '"':
                c = '"';
                break;
            case '\\':
                c = '\\';
                break;
            case '/':
                c = '/';
                break;
            case 'b':
                c = '\b';
                break;
            case 'f':
                c = '\f';
                break;
            case 'n':
                c = '\n';
                break;
            case 'r':
                c = '\r';
                break;
            case 't':
                c = '\t';
                break;
            case 'u': {
                if (p + 4 > len) {
                    free(buf);
                    return false;
                }
                int code = 0;
                for (int i = 0; i < 4; i++) {
                    int hv = hex_val(s[p++]);
                    if (hv < 0) {
                        free(buf);
                        return false;
                    }
                    code = (code << 4) | hv;
                }
                /* Requests use ASCII field names and panel text. */
                c = (code >= 0 && code <= 0x7F) ? (char)code : '?';
                break;
            }
            default:
                free(buf);
                return false;
            }
        }
        if (olen + 2 >= cap) {
            if (cap > SIZE_MAX / 2) {
                free(buf);
                return false;
            }
            cap *= 2;
            char *nb = realloc(buf, cap);
            if (nb == NULL) {
                free(buf);
                return false;
            }
            buf = nb;
        }
        buf[olen++] = c;
    }

    free(buf);
    return false;
}

static bool skip_json_value(const char *s, size_t len, size_t *pos) {
    size_t p = skip_ws(s, len, *pos);
    if (p >= len) {
        return false;
    }
    char c = s[p];
    if (c == '"') {
        *pos = p;
        return parse_json_string(s, len, pos, NULL, NULL);
    }
    if (c == '{' || c == '[') {
        char open = c;
        char close = (c == '{') ? '}' : ']';
        int depth = 1;
        p++;
        while (p < len && depth > 0) {
            if (s[p] == '"') {
                if (!parse_json_string(s, len, &p, NULL, NULL)) {
                    return false;
                }
                continue;
            }
            if (s[p] == open)
                depth++;
            else if (s[p] == close)
                depth--;
            p++;
        }
        if (depth != 0)
            return false;
        *pos = p;
        return true;
    }
    while (p < len && s[p] != ',' && s[p] != '}' && s[p] != ']' && s[p] != ' ' && s[p] != '\t' &&
           s[p] != '\r' && s[p] != '\n') {
        p++;
    }
    *pos = p;
    return true;
}

static bool find_key_value(const char *json, size_t len, const char *key, size_t *val_pos) {
    size_t p = skip_ws(json, len, 0);
    if (p >= len || json[p] != '{') {
        return false;
    }
    p = skip_ws(json, len, p + 1);
    if (p < len && json[p] == '}') {
        return false;
    }
    while (p < len) {
        char *cur_key = NULL;
        if (!parse_json_string(json, len, &p, &cur_key, NULL)) {
            return false;
        }
        p = skip_ws(json, len, p);
        if (p >= len || json[p] != ':') {
            free(cur_key);
            return false;
        }
        p = skip_ws(json, len, p + 1);
        if (strcmp(cur_key, key) == 0) {
            free(cur_key);
            *val_pos = p;
            return true;
        }
        free(cur_key);
        if (!skip_json_value(json, len, &p)) {
            return false;
        }
        p = skip_ws(json, len, p);
        if (p < len && json[p] == ',') {
            p = skip_ws(json, len, p + 1);
            continue;
        }
        break;
    }
    return false;
}

bool studio_json_get_string(const char *json, size_t len, const char *key, char **out_str,
                            size_t *out_len) {
    size_t vp = 0;
    if (!find_key_value(json, len, key, &vp)) {
        return false;
    }
    return parse_json_string(json, len, &vp, out_str, out_len);
}

bool studio_json_get_size(const char *json, size_t len, const char *key, size_t default_val,
                          bool required, size_t *out_val) {
    size_t vp = 0;
    if (!find_key_value(json, len, key, &vp)) {
        if (required)
            return false;
        *out_val = default_val;
        return true;
    }
    if (vp >= len || json[vp] < '0' || json[vp] > '9') {
        return false;
    }
    size_t v = 0;
    while (vp < len && json[vp] >= '0' && json[vp] <= '9') {
        size_t d = (size_t)(json[vp++] - '0');
        if (v > (SIZE_MAX - d) / 10) {
            return false;
        }
        v = v * 10 + d;
    }
    *out_val = v;
    return true;
}

bool studio_json_get_bool(const char *json, size_t len, const char *key, bool default_val) {
    size_t vp = 0;
    if (!find_key_value(json, len, key, &vp)) {
        return default_val;
    }
    if (vp + 4 <= len && strncmp(json + vp, "true", 4) == 0) {
        return true;
    }
    if (vp + 5 <= len && strncmp(json + vp, "false", 5) == 0) {
        return false;
    }
    return default_val;
}

void studio_json_write_string(FILE *out, const char *str) {
    fputc('"', out);
    if (str != NULL) {
        for (const unsigned char *p = (const unsigned char *)str; *p != '\0'; p++) {
            switch (*p) {
            case '"':
                fputs("\\\"", out);
                break;
            case '\\':
                fputs("\\\\", out);
                break;
            case '\b':
                fputs("\\b", out);
                break;
            case '\f':
                fputs("\\f", out);
                break;
            case '\n':
                fputs("\\n", out);
                break;
            case '\r':
                fputs("\\r", out);
                break;
            case '\t':
                fputs("\\t", out);
                break;
            default:
                if (*p < 0x20) {
                    fprintf(out, "\\u%04x", (unsigned)*p);
                } else {
                    fputc(*p, out);
                }
                break;
            }
        }
    }
    fputc('"', out);
}

void studio_json_write_error(FILE *out, const char *message) {
    fputs("{\"ok\":false,\"error\":", out);
    studio_json_write_string(out, message);
    fputs("}\n", out);
}
