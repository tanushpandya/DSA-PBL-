#!/usr/bin/env python3
"""Validate a real phased panel against direct matching and summarize population sharing."""
import argparse
import csv
import statistics
import subprocess
from collections import Counter
from pathlib import Path


MATCH_HEADER = "row_a\trow_b\tstart\tend"


def read_panel(path):
    with Path(path).open(encoding="ascii") as source:
        header = source.readline().split()
        if len(header) != 2:
            raise ValueError("Panel header must contain row and site counts")
        rows_count, sites = map(int, header)
        rows = [line.strip() for line in source if line.strip()]
    if (len(rows) != rows_count or sites == 0 or
            any(len(row) != sites or set(row) - {"0", "1"} for row in rows)):
        raise ValueError("Panel dimensions or binary alleles are invalid")
    return rows, sites


def direct_matches(rows, sites, minimum, labels):
    matches = []
    within = []
    between = []
    for row_a in range(len(rows)):
        for row_b in range(row_a + 1, len(rows)):
            run_start = 0
            run_length = 0
            longest = 0
            for site, (allele_a, allele_b) in enumerate(zip(rows[row_a], rows[row_b])):
                if allele_a == allele_b:
                    run_length += 1
                    longest = max(longest, run_length)
                else:
                    if run_length >= minimum:
                        matches.append((row_a, row_b, run_start, site))
                    run_start = site + 1
                    run_length = 0
            if run_length >= minimum:
                matches.append((row_a, row_b, run_start, sites))

            label_a = labels[row_a]
            label_b = labels[row_b]
            if label_a["sample"] != label_b["sample"]:
                group = within if label_a["pop"] == label_b["pop"] else between
                group.append(longest)
    return matches, within, between


def c_matches(matcher, panel, minimum):
    result = subprocess.run(
        [str(matcher), "matches", "pbwt", str(panel), str(minimum)],
        check=True, capture_output=True, text=True, timeout=120,
    )
    lines = result.stdout.splitlines()
    if not lines or lines[0] != MATCH_HEADER:
        raise RuntimeError("PBWT matcher returned an unexpected TSV response")
    return [tuple(map(int, line.split("\t"))) for line in lines[1:]]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("panel", type=Path)
    parser.add_argument("rows", type=Path, help="haplotypes.tsv with pop and super_pop columns")
    parser.add_argument("variants", type=Path, help="PANEL.variants.tsv for the marker range")
    parser.add_argument("--matcher", type=Path, default=Path("build/pbwt"))
    parser.add_argument("--min-length", type=int, default=12)
    args = parser.parse_args()

    rows, sites = read_panel(args.panel)
    if not 1 <= args.min_length <= sites:
        raise ValueError("--min-length must be within the panel site range")
    with args.rows.open(newline="", encoding="utf-8") as source:
        labels = list(csv.DictReader(source, delimiter="\t"))
    if len(labels) != len(rows) or any(
        not label.get("sample") or not label.get("pop") or not label.get("super_pop")
        for label in labels
    ):
        raise ValueError("Row labels must match the panel and include sample, pop, and super_pop")
    if [int(label["row"]) for label in labels] != list(range(len(rows))):
        raise ValueError("Row labels must be ordered and numbered like the panel")

    expected, within, between = direct_matches(rows, sites, args.min_length, labels)
    actual = c_matches(args.matcher.resolve(), args.panel.resolve(), args.min_length)
    if sorted(expected) != sorted(actual):
        expected_set = set(expected)
        actual_set = set(actual)
        raise AssertionError(
            f"PBWT differs from direct scan: {len(expected_set - actual_set)} missing, "
            f"{len(actual_set - expected_set)} unexpected intervals"
        )

    if not within or not between:
        raise ValueError("The panel needs multiple samples from multiple populations")
    within_mean = statistics.mean(within)
    between_mean = statistics.mean(between)
    if within_mean <= between_mean:
        raise AssertionError(
            "The selected data did not show longer mean maximum matches within "
            "the selected populations than between them."
        )

    sample_counts = Counter(label["sample"] for label in labels)
    population_counts = Counter(
        label["pop"] for label in labels if label["haplotype"] == "1"
    )
    with args.variants.open(newline="", encoding="utf-8") as source:
        variants = list(csv.DictReader(source, delimiter="\t"))
    if len(variants) != sites:
        raise ValueError("Variant metadata count does not match panel markers")

    print(
        f"PASS: PBWT exactly matches an independent direct scan for {len(actual):,} "
        f"maximal intervals of length >= {args.min_length} across "
        f"{len(rows)} haplotypes × {sites:,} SNPs ({len(rows) * (len(rows) - 1) // 2:,} pairs)."
    )
    print(
        f"Population signal: mean longest exact run is {within_mean:.1f} markers "
        f"within the selected populations (n={len(within):,} cross-individual pairs) "
        f"vs {between_mean:.1f} across populations (n={len(between):,}); "
        f"{(within_mean / between_mean - 1) * 100:.1f}% longer."
    )
    print(
        "Samples per population: " +
        ", ".join(f"{population}={count}" for population, count in sorted(population_counts.items()))
    )
    print(
        f"Marker span: chr{variants[0]['chrom']}:{variants[0]['pos']}-"
        f"{variants[-1]['pos']}; sample count={len(sample_counts)}."
    )
    print("Exploratory population-level sharing only; this is not a clinical or individual-ancestry conclusion.")


if __name__ == "__main__":
    main()
