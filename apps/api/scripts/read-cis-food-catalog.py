"""Stream the product and market evidence members of the supplied catalog ZIP."""
import csv
import io
import json
import sys
import zipfile
from collections import defaultdict


def rows(archive, name):
    with archive.open(name) as member:
        yield from csv.DictReader(io.TextIOWrapper(member, encoding="utf-8-sig"))


def main(path):
    sys.stdout.reconfigure(encoding="utf-8")
    with zipfile.ZipFile(path) as archive:
        markets = defaultdict(set)
        for row in rows(archive, "market_evidence.csv"):
            markets[row["gtin14"]].add((row["market"], row["evidence"]))

        seen = set()
        for row in rows(archive, "products.csv"):
            key = row["gtin14"]
            if key in seen:
                raise ValueError(f"Duplicate GTIN in products.csv: {key}")
            seen.add(key)
            evidence = sorted(markets.pop(key, ()))
            if set(row["documented_markets"].split(",")) - {""} != {item[0] for item in evidence}:
                raise ValueError(f"Inconsistent market evidence for GTIN {key}")
            row["nutrients_json"] = json.loads(row["nutrients_json"])
            row["market_evidence"] = evidence
            print(json.dumps(row, ensure_ascii=False))

        if markets or not seen:
            raise ValueError("Missing product records in products.csv")


if __name__ == "__main__":
    main(sys.argv[1])
