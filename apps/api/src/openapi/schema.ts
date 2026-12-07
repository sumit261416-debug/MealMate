import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { $Enums, Prisma } from "@prisma/client";
import { z } from "zod";

/** JSON Schema helpers for the API document. Model and enum shapes come from the Prisma schema. */
export type Schema = Record<string, unknown>;

const { models } = Prisma.dmmf.datamodel;

// The client's model data doesn't say which fields are optional, so read that from the schema saved next to it.
const clientPackage = createRequire(import.meta.url).resolve("@prisma/client/package.json");
const schemaFile = readFileSync(path.join(path.dirname(clientPackage), "../../.prisma/client/schema.prisma"), "utf8");
const optionalFields = new Set(
  [...schemaFile.matchAll(/^model (\w+) \{([^}]*)^\}/gm)].flatMap(([, model, body]) =>
    [...body.matchAll(/^\s+(\w+)\s+\w+\?/gm)].map(([, field]) => `${model}.${field}`),
  ),
);

const SCALARS: Record<string, Schema> = {
  String: { type: "string" },
  Int: { type: "integer" },
  Float: { type: "number" },
  Boolean: { type: "boolean" },
  DateTime: { type: "string", format: "date-time" },
  Json: {},
};

export const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
export const arr = (items: Schema): Schema => ({ type: "array", items });
export const nullable = (schema: Schema): Schema => ({ anyOf: [schema, { type: "null" }] });
export const obj = (properties: Record<string, Schema>): Schema => ({
  type: "object",
  required: Object.keys(properties),
  properties,
});

export const str: Schema = SCALARS.String;
export const int: Schema = SCALARS.Int;
export const bool: Schema = SCALARS.Boolean;
export const date: Schema = SCALARS.DateTime;
export const paise: Schema = { type: "integer", description: "Amount in paise (100 = ₹1)" };

function modelProperties(name: string): Record<string, Schema> {
  const model = models.find((m) => m.name === name);
  if (!model) throw new Error(`Unknown model ${name}`);
  return Object.fromEntries(
    model.fields
      .filter((field) => field.kind !== "object")
      .map((field) => {
        const base =
          field.kind === "enum" ? ref(field.type) : field.name.includes("Paise") ? paise : SCALARS[field.type];
        return [field.name, optionalFields.has(`${name}.${field.name}`) && field.type !== "Json" ? nullable(base) : base];
      }),
  );
}

/** Only the named fields of a model, as returned by a Prisma `select`. */
export function pick(name: string, ...fields: string[]): Schema {
  const all = modelProperties(name);
  return obj(
    Object.fromEntries(
      fields.map((field) => {
        if (!all[field]) throw new Error(`Unknown field ${name}.${field}`);
        return [field, all[field]];
      }),
    ),
  );
}

/** A schema plus extra properties, as returned by a Prisma `include`. */
export const extend = (base: Schema, properties: Record<string, Schema>): Schema => ({
  allOf: [base, obj(properties)],
});

/** One page of a list. */
export const page = (item: Schema, extra: Record<string, Schema> = {}): Schema =>
  obj({ page: int, pageSize: int, total: int, items: arr(item), ...extra });

/** Request schema, straight from the zod schema the route validates with. */
export function fromZod(schema: z.ZodType): Schema {
  const { $schema: _, ...json } = z.toJSONSchema(schema, {
    io: "input",
    override: ({ jsonSchema }) => {
      // Noise: zod's own number bounds, and the regexes behind named formats.
      if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
      if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER) delete jsonSchema.minimum;
      if (jsonSchema.format) delete jsonSchema.pattern;
    },
  });
  return json;
}

const MODELS = [
  "AuditLog",
  "CustomerAddress",
  "DeliveryTask",
  "KitchenPartner",
  "MealSlot",
  "Menu",
  "MenuItem",
  "Order",
  "OrderItem",
  "OrderStatusHistory",
  "PartnerDocument",
  "Payment",
  "Refund",
  "ServiceArea",
  "Subscription",
  "SupportTicket",
];

export const modelComponents: Record<string, Schema> = {
  ...Object.fromEntries(MODELS.map((name) => [name, obj(modelProperties(name))])),
  ...Object.fromEntries(Object.entries($Enums).map(([name, values]) => [name, { type: "string", enum: Object.keys(values) }])),
};
