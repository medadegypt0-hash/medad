import crypto from "node:crypto";
import { getDoc, patchDoc, queryCollection, setDoc } from "./firestore.ts";

// Finished files (the designed PDFs) stored in Firestore itself, in chunks, so delivery needs no
// external host and no disk that survives only until the next deploy.
// Firestore caps a document at 1 MiB; a chunk doc holds ~525 KB of bytes as base64, well inside it.

export const EDITION_FILE_COLLECTION = "edition_files";
export const EDITION_FILE_META = "edition_file_meta";
export const MAX_CHUNK_BASE64 = 700_000;

export interface EditionFileMeta {
  slug: string;
  totalChunks: number;
  bytes: number;
  checksum: string; // sha256 hex of the whole file
  contentType: string;
  filename: string;
  createdAt: string;
  updatedAt: string;
}

function chunkId(slug: string, index: number): string {
  return `${slug}__${String(index).padStart(4, "0")}`;
}

export async function putEditionFileChunk(input: {
  slug: string;
  index: number;
  totalChunks: number;
  data: string;
  checksum: string;
  bytes: number;
  contentType: string;
  filename: string;
  final: boolean;
}): Promise<{ ok: true; index: number; totalChunks: number }> {
  if (!Number.isInteger(input.index) || input.index < 0 || input.index >= input.totalChunks) {
    throw new Error("invalid chunk index");
  }
  if (!input.data || input.data.length > MAX_CHUNK_BASE64) {
    throw new Error("chunk data missing or too large");
  }
  const now = new Date().toISOString();
  await setDoc(EDITION_FILE_COLLECTION, chunkId(input.slug, input.index), {
    slug: input.slug,
    index: input.index,
    data: input.data,
    updatedAt: now,
  });
  if (input.final) {
    const meta: EditionFileMeta = {
      slug: input.slug,
      totalChunks: input.totalChunks,
      bytes: input.bytes,
      checksum: input.checksum.toLowerCase(),
      contentType: input.contentType,
      filename: input.filename,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(EDITION_FILE_META, input.slug, meta as unknown as Record<string, unknown>);
  }
  return { ok: true, index: input.index, totalChunks: input.totalChunks };
}

export async function getEditionFileMeta(slug: string): Promise<EditionFileMeta | null> {
  const doc = await getDoc<EditionFileMeta>(EDITION_FILE_META, slug);
  return doc ?? null;
}

export class EditionFileError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

/** Reassembles the file and verifies its checksum before anything is sent. */
export async function readEditionFile(
  slug: string
): Promise<{ buffer: Buffer; meta: EditionFileMeta }> {
  const meta = await getEditionFileMeta(slug);
  if (!meta) throw new EditionFileError("no stored file for this edition", "file_missing");
  const rows = await queryCollection<{ slug: string; index: number; data: string }>(
    EDITION_FILE_COLLECTION,
    [{ field: "slug", op: "EQUAL", value: slug }],
    100
  );
  const ordered = rows
    .filter((row) => row.slug === slug && typeof row.data === "string")
    .sort((a, b) => a.index - b.index);
  if (ordered.length !== meta.totalChunks) {
    throw new EditionFileError(
      `chunk count mismatch: have ${ordered.length} of ${meta.totalChunks}`,
      "chunks_missing"
    );
  }
  for (let i = 0; i < ordered.length; i += 1) {
    if (ordered[i].index !== i) {
      throw new EditionFileError(`chunk gap at ${i}`, "chunks_missing");
    }
  }
  const buffer = Buffer.concat(ordered.map((row) => Buffer.from(row.data, "base64")));
  const digest = crypto.createHash("sha256").update(buffer).digest("hex");
  if (digest !== meta.checksum) {
    throw new EditionFileError("checksum mismatch", "checksum_mismatch");
  }
  if (buffer.byteLength !== meta.bytes) {
    throw new EditionFileError(
      `size mismatch: ${buffer.byteLength} vs ${meta.bytes}`,
      "size_mismatch"
    );
  }
  return { buffer, meta };
}

/** Called when an edition is replaced or unpublished: forget the old file. */
export async function clearEditionFile(slug: string): Promise<void> {
  await patchDoc(EDITION_FILE_META, slug, { totalChunks: 0, updatedAt: new Date().toISOString() });
}
