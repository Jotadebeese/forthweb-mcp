import crypto from "node:crypto";
import { z } from "zod";

export const GenerateSecretInputSchema = z.object({
  kind: z
    .enum(["uuid-v7", "uuid-v4", "api-key", "password"])
    .default("uuid-v7")
    .describe("Secret format to generate using local CSPRNG."),
  count: z
    .number()
    .int()
    .min(1)
    .max(25)
    .default(1)
    .describe("How many values to generate (1-25)."),
  prefix: z
    .string()
    .max(32)
    .optional()
    .describe("Optional prefix for api-key values (e.g. 'fw_live_')."),
  encoding: z
    .enum(["base64url", "hex"])
    .default("base64url")
    .describe("Encoding used when kind is 'api-key'."),
  byteLength: z
    .number()
    .int()
    .min(16)
    .max(64)
    .default(32)
    .describe("Random entropy length in bytes for 'api-key' (16-64)."),
  length: z
    .number()
    .int()
    .min(12)
    .max(128)
    .default(24)
    .describe("Character length when kind is 'password' (12-128)."),
  includeSymbols: z
    .boolean()
    .default(true)
    .describe("Include punctuation symbols when kind is 'password'."),
  excludeAmbiguous: z
    .boolean()
    .default(true)
    .describe("Avoid visually ambiguous characters (0, O, 1, l, I) in passwords."),
});

export type GenerateSecretInput = z.infer<typeof GenerateSecretInputSchema>;

export interface GenerateSecretResult {
  kind: GenerateSecretInput["kind"];
  count: number;
  values: string[];
  entropyBits: number;
}

function generateUuidV7(): string {
  const bytes = crypto.randomBytes(16);
  const nowMs = BigInt(Date.now());

  // 48-bit big-endian Unix epoch millisecond timestamp
  bytes[0] = Number((nowMs >> 40n) & 0xffn);
  bytes[1] = Number((nowMs >> 32n) & 0xffn);
  bytes[2] = Number((nowMs >> 24n) & 0xffn);
  bytes[3] = Number((nowMs >> 16n) & 0xffn);
  bytes[4] = Number((nowMs >> 8n) & 0xffn);
  bytes[5] = Number(nowMs & 0xffn);

  // Version 7 (0111) + RFC 4122/9562 variant (10xx)
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function pickRandomChar(alphabet: string): string {
  return alphabet[crypto.randomInt(0, alphabet.length)];
}

function generatePassword(options: {
  length: number;
  includeSymbols: boolean;
  excludeAmbiguous: boolean;
}): { value: string; alphabetSize: number } {
  const lower = options.excludeAmbiguous
    ? "abcdefghijkmnopqrstuvwxyz"
    : "abcdefghijklmnopqrstuvwxyz";
  const upper = options.excludeAmbiguous
    ? "ABCDEFGHJKLMNPQRSTUVWXYZ"
    : "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const digits = options.excludeAmbiguous ? "23456789" : "0123456789";
  const symbols = "!@#$%^&*-_=+?";

  const pools = [lower, upper, digits];
  if (options.includeSymbols) {
    pools.push(symbols);
  }
  const combined = pools.join("");

  // Ensure every enabled character class is represented at least once, then Fisher-Yates shuffle.
  const chars: string[] = pools.map((pool) => pickRandomChar(pool));
  while (chars.length < options.length) {
    chars.push(pickRandomChar(combined));
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return {
    value: chars.join(""),
    alphabetSize: combined.length,
  };
}

export function runGenerateSecret(
  rawInput: Partial<GenerateSecretInput>,
): GenerateSecretResult {
  const input = GenerateSecretInputSchema.parse(rawInput);
  const values: string[] = [];
  let entropyBits = 122;

  for (let i = 0; i < input.count; i++) {
    switch (input.kind) {
      case "uuid-v7":
        values.push(generateUuidV7());
        entropyBits = 74;
        break;
      case "uuid-v4":
        values.push(crypto.randomUUID());
        entropyBits = 122;
        break;
      case "api-key": {
        const token = crypto.randomBytes(input.byteLength).toString(input.encoding);
        values.push(`${input.prefix ?? ""}${token}`);
        entropyBits = input.byteLength * 8;
        break;
      }
      case "password": {
        const result = generatePassword({
          length: input.length,
          includeSymbols: input.includeSymbols,
          excludeAmbiguous: input.excludeAmbiguous,
        });
        values.push(result.value);
        entropyBits = Math.round(input.length * Math.log2(result.alphabetSize));
        break;
      }
    }
  }

  return {
    kind: input.kind,
    count: values.length,
    values,
    entropyBits,
  };
}
