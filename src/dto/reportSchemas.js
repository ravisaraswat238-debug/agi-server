// @ts-check
import { z } from 'zod';

export const TypeEnum = z.enum(['GEMSTONE','DIAMOND','JEWELLERY','GOLD','RUDRAKSHA']);

// ---- Per-type detail schemas ----
export const GemstoneDetails = z.object({
  identificationName: z.string().optional(),
  weight: z.string(),
  dimension: z.string().optional(),
  shape: z.string().optional(),
  colour: z.string().optional(),
  refractiveIndex: z.string().optional(),
  specificGravity: z.string().optional(),
  hardness: z.string().optional(),
  comments: z.string().optional(),
});

export const DiamondDetails = z.object({
  identificationName: z.string().optional(),
  weight: z.string(),
  dimension: z.string().optional(),
  shape: z.string().optional(),
  colour: z.string().optional(),
  clarity: z.string().optional(),
  symmetry: z.string().optional(),
  girdle: z.string().optional(),
  fluorescence: z.string().optional(),
  comments: z.string().optional(),
});

export const JewelleryDetails = z.object({
  description: z.string().optional(),
  grossWeight: z.string().optional(),
  stoneWeight: z.string().optional(),
  metalWeight: z.string().optional(),
  shape: z.string().optional(),
  colour: z.string().optional(),
  clarity: z.string().optional(),
  finish: z.string().optional(),
  comments: z.string().optional(),
});

export const GoldDetails = z.object({
  description: z.string().optional(),
  weight: z.string().optional(),
  shape: z.string().optional(),
  colour: z.string().optional(),
  clarity: z.string().optional(),
  finish: z.string().optional(),
  polish: z.string().optional(),
  symmetry: z.string().optional(),
  comments: z.string().optional(),
});

export const RudrakshaDetails = z.object({
  weight: z.string().optional(),
  shape: z.string().optional(),
  dimensions: z.string().optional(),
  faces: z.string().optional(),
  artificialFaces: z.string().optional(),
  colour: z.string().optional(),
  identification: z.string().optional(),
  comments: z.string().optional(),
});

// Map to pick the right schema at runtime
export const DetailsSchemaByType = {
  GEMSTONE: GemstoneDetails,
  DIAMOND: DiamondDetails,
  JEWELLERY: JewelleryDetails,
  GOLD: GoldDetails,
  RUDRAKSHA: RudrakshaDetails,
};

// Outer body schema: validate basic fields, leave `details` as unknown
export const SubmitBodyBase = z.object({
  type: TypeEnum,
  reportNumber: z.string().min(1).optional(),     // DB default if omitted
  templateCardVersion: z.string().optional(),
  templateSheetVersion: z.string().optional(),
  details: z.unknown(),                           // validate after we know `type`
});
