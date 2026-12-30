#!/usr/bin/env python3
"""Translate a normalized PBWT panel back to sample-labelled REF/ALT alleles."""
import argparse
import csv


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("panel")
    parser.add_argument("rows", help="haplotypes.tsv from vcf_to_panel.py")
    parser.add_argument("variants", help="PANEL.variants.tsv from vcf_to_panel.py")
    parser.add_argument("output", help="translated TSV output")
    args = parser.parse_args()
    with open(args.panel, encoding="utf-8") as handle:
        dims = handle.readline().split()
        if len(dims) != 2:
            raise ValueError("Panel header must contain row and site counts")
        row_count, site_count = map(int, dims)
        matrix = [line.strip() for line in handle if line.strip()]
    if len(matrix) != row_count or any(len(row) != site_count or set(row) - {"0", "1"} for row in matrix):
        raise ValueError("Panel dimensions or binary alleles are invalid")
    with open(args.rows, newline="", encoding="utf-8") as handle:
        labels = list(csv.DictReader(handle, delimiter="\t"))
    with open(args.variants, newline="", encoding="utf-8") as handle:
        variants = list(csv.DictReader(handle, delimiter="\t"))
    if len(labels) != row_count or len(variants) != site_count:
        raise ValueError("Row or variant metadata dimensions do not match panel")
    with open(args.output, "w", newline="", encoding="utf-8") as out:
        writer = csv.writer(out, delimiter="\t")
        writer.writerow(["row", "sample", "haplotype", "site", "chrom", "pos", "variant_id", "allele"])
        for row_id, bits in enumerate(matrix):
            label = labels[row_id]
            for site, bit in enumerate(bits):
                variant = variants[site]
                allele = variant["ref_for_0"] if bit == "0" else variant["alt_for_1"]
                writer.writerow([row_id, label["sample"], label["haplotype"], site,
                                 variant["chrom"], variant["pos"], variant["id"], allele])


if __name__ == "__main__":
    main()
