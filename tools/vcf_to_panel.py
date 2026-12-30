#!/usr/bin/env python3
"""Convert a phased, biallelic VCF into the PBWT 0/1 panel plus reversible metadata."""
import argparse
import gzip
import csv
import sys
import io
import shutil
import tempfile
from contextlib import ExitStack, contextmanager
from urllib.request import urlopen
from pathlib import Path


def open_text(path):
    path = str(path)
    return gzip.open(path, "rt", encoding="utf-8") if path.endswith(".gz") else open(path, encoding="utf-8")


@contextmanager
def open_vcf(source):
    if source == "-":
        with io.TextIOWrapper(gzip.GzipFile(fileobj=sys.stdin.buffer), encoding="utf-8") as handle:
            yield handle
    elif source.startswith("https://"):
        with urlopen(source, timeout=60) as response:
            with io.TextIOWrapper(gzip.GzipFile(fileobj=response), encoding="utf-8") as handle:
                yield handle
    else:
        with open_text(source) as handle:
            yield handle


def selected_record_fields(line, sample_indexes):
    """Read the fixed VCF columns and only the requested sample columns."""
    end = len(line)
    while end > 0 and line[end - 1] in "\r\n":
        end -= 1

    fixed = []
    cursor = 0
    for _ in range(9):
        tab = line.find("\t", cursor, end)
        if tab < 0:
            raise ValueError("Malformed VCF record: fewer than nine fixed columns")
        fixed.append(line[cursor:tab])
        cursor = tab + 1

    selected_calls = []
    sample_index = 0
    for target in sample_indexes:
        while sample_index < target:
            tab = line.find("\t", cursor, end)
            if tab < 0:
                raise ValueError("Malformed VCF record: selected sample column is missing")
            cursor = tab + 1
            sample_index += 1

        tab = line.find("\t", cursor, end)
        if tab < 0:
            tab = end
        selected_calls.append(line[cursor:tab])
        cursor = tab + 1
        sample_index += 1

    return fixed, selected_calls


def convert(source, panel_path, metadata_path, max_sites, samples, skip_invalid_sites=False,
            sample_metadata=None):
    if max_sites < 0:
        raise ValueError("--max-sites must be zero (all sites) or a positive number")
    if not samples:
        raise ValueError("Choose a manageable sample subset with --samples")

    panel_path = Path(panel_path)
    panel_path.parent.mkdir(parents=True, exist_ok=True)
    metadata_path = Path(metadata_path)
    metadata_path.parent.mkdir(parents=True, exist_ok=True)
    variant_path = Path(str(panel_path) + ".variants.tsv")
    allele_map_path = Path(str(panel_path) + ".alleles.map")
    annotations = {}
    if sample_metadata:
        with open(sample_metadata, newline="", encoding="utf-8") as metadata:
            reader = csv.DictReader(metadata, delimiter="\t")
            if not {"sample", "pop", "super_pop"}.issubset(reader.fieldnames or ()):
                raise ValueError("Sample metadata must contain sample, pop, and super_pop columns")
            annotations = {
                row["sample"]: (row["pop"], row["super_pop"])
                for row in reader
                if row.get("sample") and row.get("pop") and row.get("super_pop")
            }
        missing = set(samples).difference(annotations)
        if missing:
            raise ValueError("Sample metadata missing: " + ", ".join(sorted(missing)))

    names = []
    indexes = []
    site_count = 0
    with ExitStack() as stack:
        with open_vcf(source) as handle:
            row_files = None
            ref_file = None
            alt_file = None
            variant_writer = None

            for line in handle:
                if line.startswith("##"):
                    continue
                if line.startswith("#CHROM"):
                    fields = line.rstrip("\r\n").split("\t")
                    all_names = fields[9:]
                    wanted = set(samples)
                    missing = wanted.difference(all_names)
                    if missing:
                        raise ValueError("VCF samples not found: " + ", ".join(sorted(missing)))
                    indexes = [i for i, name in enumerate(all_names) if name in wanted]
                    names = [all_names[i] for i in indexes]
                    if len(names) != len(wanted):
                        raise ValueError("Sample names in --samples must be unique")
                    row_files = [
                        stack.enter_context(tempfile.TemporaryFile(mode="w+t", encoding="ascii"))
                        for _ in range(2 * len(names))
                    ]
                    ref_file = stack.enter_context(tempfile.TemporaryFile(mode="w+t", encoding="ascii"))
                    alt_file = stack.enter_context(tempfile.TemporaryFile(mode="w+t", encoding="ascii"))
                    variant_out = stack.enter_context(variant_path.open("w", newline="", encoding="utf-8"))
                    variant_writer = csv.writer(variant_out, delimiter="\t", lineterminator="\n")
                    variant_writer.writerow(["site", "chrom", "pos", "id", "ref_for_0", "alt_for_1"])
                    continue
                if line.startswith("#"):
                    continue
                if names is None:
                    raise ValueError("VCF #CHROM header is missing")

                fields, calls = selected_record_fields(line, indexes)
                chrom, pos, ident, ref, alt, qual, filt, info, fmt = fields
                if "," in alt or len(ref) != 1 or len(alt) != 1 or ref not in "ACGT" or alt not in "ACGT":
                    continue
                keys = fmt.split(":")
                if "GT" not in keys:
                    if skip_invalid_sites:
                        continue
                    raise ValueError(f"No GT field at {chrom}:{pos}")

                gt_index = keys.index("GT")
                parsed = []
                invalid_call = None
                for sample, call in zip(names, calls):
                    call_fields = call.split(":")
                    if gt_index >= len(call_fields):
                        invalid_call = f"No GT value for {sample} at {chrom}:{pos}"
                        break
                    gt = call_fields[gt_index]
                    alleles = gt.split("|")
                    if len(alleles) != 2 or any(a not in ("0", "1") for a in alleles):
                        invalid_call = f"Unphased/missing genotype for {sample} at {chrom}:{pos}: {gt}"
                        break
                    parsed.extend(alleles)
                if invalid_call:
                    if skip_invalid_sites:
                        continue
                    raise ValueError(invalid_call)

                for row_file, allele in zip(row_files, parsed):
                    row_file.write(allele)
                ref_file.write(ref)
                alt_file.write(alt)
                variant_writer.writerow([site_count, chrom, pos, ident, ref, alt])
                site_count += 1
                if max_sites and site_count >= max_sites:
                    break

        if site_count == 0 or not names:
            raise ValueError("No usable phased biallelic SNPs found")

        with panel_path.open("w", encoding="ascii") as out:
            out.write(f"{len(row_files)} {site_count}\n")
            for row_file in row_files:
                row_file.seek(0)
                shutil.copyfileobj(row_file, out, length=1024 * 1024)
                out.write("\n")

        with allele_map_path.open("w", encoding="ascii") as out:
            ref_file.seek(0)
            shutil.copyfileobj(ref_file, out, length=1024 * 1024)
            out.write("\n")
            alt_file.seek(0)
            shutil.copyfileobj(alt_file, out, length=1024 * 1024)
            out.write("\n")

    with metadata_path.open("w", newline="", encoding="utf-8") as out:
        writer = csv.writer(out, delimiter="\t", lineterminator="\n")
        writer.writerow(["row", "sample", "haplotype"] +
                        (["pop", "super_pop"] if annotations else []))
        for i, sample in enumerate(names):
            extra = [*annotations[sample]] if annotations else []
            writer.writerow([2 * i, sample, 1, *extra])
            writer.writerow([2 * i + 1, sample, 2, *extra])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vcf", help="VCF/VCF.gz path, HTTPS URL to gzip VCF, or - for stdin")
    parser.add_argument("panel", help="output normalized 0/1 panel")
    parser.add_argument("--rows", default="haplotypes.tsv", help="sample/haplotype row labels TSV")
    parser.add_argument("--samples", nargs="+", required=True, help="sample IDs to retain")
    parser.add_argument("--sample-metadata", help="TSV with sample/pop/super_pop columns to copy into row labels")
    parser.add_argument("--max-sites", type=int, default=512, help="0 keeps every usable SNP")
    parser.add_argument("--skip-invalid-sites", action="store_true",
                        help="skip sites with unphased or missing selected genotypes")
    args = parser.parse_args()
    convert(args.vcf, args.panel, args.rows, args.max_sites, args.samples,
            args.skip_invalid_sites, args.sample_metadata)


if __name__ == "__main__":
    main()
