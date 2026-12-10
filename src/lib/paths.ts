import fs from "node:fs/promises";
import path from "node:path";

const IS_WINDOWS = process.platform === "win32";

function normalizeCase(targetPath: string): string {
  return IS_WINDOWS ? targetPath.toLowerCase() : targetPath;
}

async function resolveNearestRealPath(targetPath: string): Promise<string> {
  const resolved = path.resolve(targetPath);
  const trailingSegments: string[] = [];
  let cursor = resolved;

  while (true) {
    try {
      const realBase = await fs.realpath(cursor);
      return path.join(realBase, ...trailingSegments);
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        return resolved;
      }
      trailingSegments.unshift(path.basename(cursor));
      cursor = parent;
    }
  }
}

function isWithinRoot(candidatePath: string, rootRealPath: string): boolean {
  const rel = path.relative(
    normalizeCase(rootRealPath),
    normalizeCase(candidatePath),
  );
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export async function normalizeAllowedRoots(roots: string[]): Promise<string[]> {
  return Promise.all(roots.map((root) => resolveNearestRealPath(root)));
}

export async function assertWithinAllowedRoots(
  targetPath: string,
  allowedRoots: string[],
): Promise<string> {
  const realCandidate = await resolveNearestRealPath(targetPath);

  if (allowedRoots.length === 0) {
    return realCandidate;
  }

  const normalizedRoots = await normalizeAllowedRoots(allowedRoots);
  const allowed = normalizedRoots.some((root) => isWithinRoot(realCandidate, root));

  if (!allowed) {
    throw new Error(
      `Access denied: "${targetPath}" is outside allowed workspace roots (${normalizedRoots.join(", ")}).`,
    );
  }

  return realCandidate;
}

export async function resolveSafeInputPath(
  inputPath: string,
  allowedRoots: string[],
): Promise<string> {
  const safePath = await assertWithinAllowedRoots(inputPath, allowedRoots);
  let stat;
  try {
    stat = await fs.stat(safePath);
  } catch {
    throw new Error(`Input file does not exist: ${inputPath}`);
  }

  if (!stat.isFile()) {
    throw new Error(`Input path is not a regular file: ${inputPath}`);
  }

  return safePath;
}

export async function resolveSafeOutputPath(params: {
  inputRealPath: string;
  outputPath?: string;
  defaultSuffix?: string;
  newExtension: string;
  overwrite: boolean;
  allowedRoots: string[];
}): Promise<string> {
  const {
    inputRealPath,
    outputPath,
    defaultSuffix = "",
    newExtension,
    overwrite,
    allowedRoots,
  } = params;

  const parsedInput = path.parse(inputRealPath);
  const normalizedExt = newExtension.startsWith(".")
    ? newExtension
    : `.${newExtension}`;

  let candidate: string;
  if (outputPath && outputPath.trim().length > 0) {
    candidate = path.resolve(outputPath);
  } else {
    let suffix = defaultSuffix;
    if (!suffix && parsedInput.ext.toLowerCase() === normalizedExt.toLowerCase()) {
      suffix = "-optimized";
    }
    candidate = path.join(parsedInput.dir, `${parsedInput.name}${suffix}${normalizedExt}`);
  }

  const safeOutput = await assertWithinAllowedRoots(candidate, allowedRoots);

  if (
    normalizeCase(safeOutput) === normalizeCase(inputRealPath) &&
    !overwrite
  ) {
    throw new Error(
      `Refusing to overwrite input file "${inputRealPath}". Pass overwrite: true or specify a different outputPath.`,
    );
  }

  if (!overwrite) {
    try {
      await fs.access(safeOutput);
      throw new Error(
        `Output file already exists: "${safeOutput}". Pass overwrite: true or choose a new outputPath.`,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }

  return safeOutput;
}
