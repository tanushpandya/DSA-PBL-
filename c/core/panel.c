#include "panel.h"
#include <stdlib.h>

typedef struct {
    FILE *file;
    const char *data;
    size_t size;
    size_t pos;
} PanelSource;

static int source_getc(PanelSource *source) {
    if (source->file != NULL) {
        return fgetc(source->file);
    }
    if (source->pos >= source->size) {
        return EOF;
    }
    return (unsigned char)source->data[source->pos++];
}

/* Normalize CRLF while leaving a bare carriage return invalid. */
static int read_char(PanelSource *source) {
    int ch = source_getc(source);
    if (ch == '\r' && source_getc(source) == '\n') {
        return '\n';
    }
    return ch;
}

static size_t read_dimension(PanelSource *source, int *ch) {
    size_t value = 0;
    while (*ch >= '0' && *ch <= '9') {
        size_t digit = (size_t)(*ch - '0');
        if (value > (SIZE_MAX - digit) / 10) {
            return 0;
        }
        value = value * 10 + digit;
        *ch = read_char(source);
    }
    return value;
}

static PbwtStatus read_panel(PanelSource *source, HaplotypePanel *panel) {
    int ch = read_char(source);
    size_t rows = read_dimension(source, &ch);
    if (rows == 0 || (ch != ' ' && ch != '\t')) {
        return PBWT_INVALID_INPUT;
    }
    do {
        ch = read_char(source);
    } while (ch == ' ' || ch == '\t');

    size_t sites = read_dimension(source, &ch);
    if (sites == 0 || rows > SIZE_MAX / sites || ch != '\n') {
        return PBWT_INVALID_INPUT;
    }

    panel->alleles = malloc(rows * sites);
    if (panel->alleles == NULL) {
        return PBWT_OUT_OF_MEMORY;
    }

    for (size_t row = 0; row < rows; row++) {
        for (size_t site = 0; site < sites; site++) {
            ch = source_getc(source);
            if (ch != '0' && ch != '1') {
                return PBWT_INVALID_INPUT;
            }
            panel->alleles[site * rows + row] = (uint8_t)(ch - '0');
        }
        ch = read_char(source);
        if (ch != '\n' && !(ch == EOF && row == rows - 1)) {
            return PBWT_INVALID_INPUT;
        }
    }
    if (ch != EOF && source_getc(source) != EOF) {
        return PBWT_INVALID_INPUT;
    }

    panel->row_count = rows;
    panel->site_count = sites;
    return PBWT_OK;
}

PbwtStatus panel_load(HaplotypePanel *panel, const char *path) {
    if (panel == NULL || path == NULL) {
        return PBWT_INVALID_INPUT;
    }
    FILE *file = fopen(path, "rb");
    if (file == NULL) {
        return PBWT_IO_ERROR;
    }

    HaplotypePanel loaded = {0};
    PanelSource source = {.file = file};
    PbwtStatus status = read_panel(&source, &loaded);
    int read_error = ferror(file);
    if (fclose(file) != 0 || read_error) {
        status = PBWT_IO_ERROR;
    }
    if (status != PBWT_OK) {
        free(loaded.alleles);
        return status;
    }
    *panel = loaded;
    return PBWT_OK;
}

PbwtStatus panel_load_buffer(HaplotypePanel *panel, const char *data, size_t size) {
    if (panel == NULL || (data == NULL && size > 0)) {
        return PBWT_INVALID_INPUT;
    }
    if (size == 0) {
        return PBWT_INVALID_INPUT;
    }
    HaplotypePanel loaded = {0};
    PanelSource source = {.data = data, .size = size, .pos = 0};
    PbwtStatus status = read_panel(&source, &loaded);
    if (status != PBWT_OK) {
        free(loaded.alleles);
        return status;
    }
    *panel = loaded;
    return PBWT_OK;
}

void panel_read(HaplotypePanel *panel, const char *path) {
    if (panel_load(panel, path) != PBWT_OK) {
        fprintf(stderr, "Could not load panel '%s'.\n", path == NULL ? "" : path);
        exit(EXIT_FAILURE);
    }
}
