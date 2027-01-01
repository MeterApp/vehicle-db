import type { YearBasis } from "./year-basis";

export type { YearBasis } from "./year-basis";
export type OptionKind = "wheel" | "caliper";
/**
 * How the maker offers a part: `standard` on at least the trims named, `optional` from the factory, or an
 * `accessory` the maker's dealers fit.
 */
export type Availability = "standard" | "optional" | "accessory";

export interface OptionEvidence {
  id: string;
  url: string;
  retrievedAt: string;
  /** What the source states, in our words. */
  note: string;
}

/** One part as the maker names it. The same design can be offered on many cars, sizes and finishes. */
export interface OptionDesign {
  id: string;
  kind: OptionKind;
  makeId: number;
  makeName: string;
  /** The maker's name for it, or a plain description of its spokes where the maker gives no name. */
  name: string;
  /** The maker's own option or part codes. */
  codes?: string[];
}

export interface AxleSizes {
  front: string;
  /** Present only when the rear differs. */
  rear?: string;
}

/** One catalog vehicle over a run of years with the same `modelId`. */
export interface OptionVehicle {
  makeId: number;
  modelId: number;
  modelName: string;
  yearFrom: number;
  yearTo: number;
}

export interface OptionScope {
  /** ISO 3166-1 alpha-2 market the source speaks for. */
  market: string;
  yearBasis: YearBasis;
}

interface OfferBase extends OptionScope {
  /** Stable once published. */
  id: string;
  availability: Availability;
  /** The maker's own trim names. Free text: this is not a trim catalog. */
  trims?: string[];
  /** The factory package the part comes in, in the maker's words. */
  package?: string;
  evidenceIds: string[];
}

export interface WheelOffer extends OfferBase {
  kind: "wheel";
  /** Absent when the source gives a size without saying which wheel it is. */
  design?: OptionDesign;
  finish?: string;
  /**
   * The wheel's look: design and finish, the same key on every car that offers it. This is the key to store
   * pictures and saved choices under. Absent without a design.
   */
  look?: string;
  /** Rim diameter in inches. */
  diameter: number;
  /** Present only when the rear differs. */
  rearDiameter?: number;
  /** Rim width in inches. */
  width?: number;
  rearWidth?: number;
  /** Offset (ET) in millimetres. */
  offset?: number;
  rearOffset?: number;
  /** Tire sizes as the maker prints them, for example `285/35R23`. */
  tires?: AxleSizes;
}

export interface CaliperOffer extends OfferBase {
  kind: "caliper";
  design?: OptionDesign;
  /** The maker's colour name in lower case, for example `red`. */
  color: string;
  look?: string;
}

export type VehicleOption = WheelOffer | CaliperOffer;

/** What a wheel needs to bolt on to this vehicle. */
export interface WheelFitment extends OptionScope {
  /** Studs x pitch circle in millimetres, for example `5x112`. */
  boltPattern?: string;
  /** Hub bore in millimetres. */
  centerBore?: number;
  /** Stud or bolt thread, for example `M14x1.5`. */
  thread?: string;
  /** The smallest rim, in inches, that clears the brakes, where the maker states one. */
  minDiameter?: number;
  evidenceIds: string[];
}

export interface OptionCoverage extends OptionScope {
  /** Kinds for which the record lists everything offered from the factory that year in that market, dealer accessories aside. */
  complete: OptionKind[];
}

export interface OptionQuery {
  year: number;
  makeId: number;
  modelId: number;
  /** ISO 3166-1 alpha-2. Without it the answer covers every market; each result names its own. */
  market?: string;
}

/** One maker's record: what is offered on some catalog vehicles in one market, as published in the bundle. */
export interface OptionRecord extends OptionScope {
  id: string;
  vehicles: OptionVehicle[];
  complete: OptionKind[];
  fitment?: Omit<WheelFitment, keyof OptionScope>;
  offers: PublishedOffer[];
}
type Published<T extends VehicleOption> = Omit<T, "design" | "look" | keyof OptionScope> & { designId?: string };
export type PublishedOffer = Published<WheelOffer> | Published<CaliperOffer>;

export interface OptionsData {
  designs: OptionDesign[];
  evidence: OptionEvidence[];
  records: OptionRecord[];
}
