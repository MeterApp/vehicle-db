import { compareStrings, normalizeName } from "./catalog-types";

// Reviewed prefixes in VEH0124 Model, keyed by Make and GenModel without the make.
// Capture only the model code. Paint, emissions, transmission and trim variants
// never count as a second code, nor do sales in two different years or types.
const codes = new Map<string, RegExp>([
  ["BENELLI/BN", /^BN (125|251|302|600I)\b/],
  ["BENELLI/LEONCINO", /^LEONCINO (125|500|800)\b/],
  ["BENELLI/TRK", /^TRK (502|702)\b/],
  ["BETA/EVO", /^EVO (?:2T|4T) (125|200|250|290|300)\b/],
  ["BMW/ALPINA", /^ALPINA (B\d+|D\d+|XB7|XD3)\b/],
  ["HONDA/CB", /^CB (\d+)\b/],
  ["LIFAN/LF 50", /^LF 50 (QGY|QT)\b/],
  ["TOYOTA/LANDCRUISER", /^LANDCRUISER (AMAZON|COLORADO|PRADO|II)\b/],
  ["YAMAHA/MT", /^MT[- ](125|01|03|07|09|10)\b/],
]);

export interface Family {
  make: string;
  model: string;
  vehicleTypeId: number;
  year: number;
  codes: string[];
}

export class FamilyObservations {
  private rows = new Map<string, Family>();

  observe(make: string, model: string, vehicleTypeId: number, year: number, description: string): void {
    const pattern = codes.get(make + "/" + model);
    if (!pattern) return;
    const code = pattern.exec(normalizeName(description))?.[1];
    if (!code) return;
    const key = [make, model, vehicleTypeId, year].join("\0");
    const row = this.rows.get(key) ?? { make, model, vehicleTypeId, year, codes: [] };
    if (!row.codes.includes(code)) row.codes.push(code);
    this.rows.set(key, row);
  }

  families(): Family[] {
    return [...this.rows.values()].filter(row => row.codes.length > 1)
      .map(row => ({ ...row, codes: [...row.codes].sort(compareStrings) }))
      .sort((a, b) => compareStrings(a.make, b.make) || compareStrings(a.model, b.model)
        || a.vehicleTypeId - b.vehicleTypeId || a.year - b.year);
  }
}
