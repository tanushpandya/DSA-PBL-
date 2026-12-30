.DEFAULT_GOAL := help
CLANG_FORMAT ?= clang-format
PYTHON ?= python3
FORMAT_DIRS := c tools tests

CORE_SOURCES := c/core/panel.c c/core/matching.c c/core/top_k.c c/core/tree.c
CORE_HEADERS := $(wildcard c/core/*.h)
API_SOURCES := $(wildcard c/api/*.c)
INCLUDES := -Ic/core -Ic/cli -Ic/api

.PHONY: help panel-menu benchmark sample-gen studio-api test format format-check test-fixtures validate-real-data
help:
	@printf '%s\n' 'make panel-menu    Build the PBWT CLI' \
		'make benchmark     Build the correctness and timing driver' \
		'make sample-gen    Build the synthetic panel generator' \
		'make studio-api    Build the PBWT Studio C JSON backend' \
		'make test          Run the C and Python regression checks' \
		'make validate-real-data Validate real 1000 Genomes results and population signal' \
		'make format        Format C sources and headers' \
		'make format-check  Check formatting without editing files' \
		'make test-fixtures Check panel fixtures against independent Python reference logic'

panel-menu: build/pbwt
benchmark: build/benchmark
sample-gen: build/sample-gen
studio-api: build/pbwt-studio-api

build/pbwt-studio-api: $(API_SOURCES) $(CORE_SOURCES) $(CORE_HEADERS) $(wildcard c/api/*.h)
	mkdir -p $(@D)
	$(CC) $(CPPFLAGS) $(INCLUDES) $(CFLAGS) $(LDFLAGS) -o $@ $(filter %.c,$^) $(LDLIBS)

build/pbwt: c/cli/pbwt_cli.c c/cli/number.c $(CORE_SOURCES) $(CORE_HEADERS) c/cli/number.h
	mkdir -p $(@D)
	$(CC) $(CPPFLAGS) $(INCLUDES) $(CFLAGS) $(LDFLAGS) -o $@ $(filter %.c,$^) $(LDLIBS)

build/benchmark: c/cli/benchmark.c c/cli/number.c $(CORE_SOURCES) $(CORE_HEADERS) c/cli/number.h
	mkdir -p $(@D)
	$(CC) $(CPPFLAGS) $(INCLUDES) $(CFLAGS) $(LDFLAGS) -o $@ $(filter %.c,$^) $(LDLIBS)

build/sample-gen: c/cli/sample_gen.c c/cli/number.c c/cli/number.h
	mkdir -p $(@D)
	$(CC) $(CPPFLAGS) $(INCLUDES) $(CFLAGS) $(LDFLAGS) -o $@ $(filter %.c,$^) $(LDLIBS)

build/check-core: tests/check_core.c $(CORE_SOURCES) $(CORE_HEADERS)
	mkdir -p $(@D)
	$(CC) $(CPPFLAGS) $(INCLUDES) $(CFLAGS) -UNDEBUG $(LDFLAGS) -o $@ $(filter %.c,$^) $(LDLIBS)

test: build/check-core panel-menu benchmark sample-gen test-fixtures
	./build/check-core
	$(PYTHON) -B tests/check_cli.py

format:
	find $(FORMAT_DIRS) -type f \( -name '*.c' -o -name '*.h' \) \
		-exec $(CLANG_FORMAT) --style=file -i {} +

format-check:
	find $(FORMAT_DIRS) -type f \( -name '*.c' -o -name '*.h' \) \
		-exec $(CLANG_FORMAT) --style=file --dry-run --Werror {} +

test-fixtures:
	$(PYTHON) tests/check_fixtures.py

validate-real-data: panel-menu
	$(PYTHON) tools/genomics/validate_panel.py \
		data/1000genomes-chr20-64x8192.txt \
		data/1000genomes-chr20-64x8192.haplotypes.tsv \
		data/1000genomes-chr20-64x8192.txt.variants.tsv \
		--matcher build/pbwt
