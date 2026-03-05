/**
 * JSON Pointer (RFC 6901) get/set and schema resolution.
 */

import type { JSONSchema } from "../types.js";

/** Decode a single JSON Pointer segment (~0 -> ~, ~1 -> /). */
function decodeSegment(segment: string): string {
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

/** Encode a segment for use in a pointer (~ -> ~0, / -> ~1). */
export function encodeSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

/** Split pointer into segments; "" or "/" yields []. "/a/b" yields ["a","b"]. */
export function pointerSegments(pointer: string): string[] {
  if (!pointer || pointer === "/") return [];
  const parts = pointer.split("/").filter(Boolean);
  return parts.map(decodeSegment);
}

/** Get value at JSON Pointer. Returns undefined if path does not exist. */
export function getValue(data: unknown, pointer: string): unknown {
  const segments = pointerSegments(pointer);
  if (segments.length === 0) return data;
  let current: unknown = data;
  for (const seg of segments) {
    if (current === null || typeof current !== "object") return undefined;
    if (Array.isArray(current)) {
      const i = parseInt(seg, 10);
      if (String(i) !== seg || i < 0 || i >= current.length) return undefined;
      current = current[i];
    } else {
      current = (current as Record<string, unknown>)[seg];
    }
  }
  return current;
}

/** Set value at JSON Pointer; mutates data. Creates intermediate objects/arrays if needed. */
export function setValue(data: unknown, pointer: string, value: unknown): void {
  const segments = pointerSegments(pointer);
  if (segments.length === 0) {
    // Cannot replace root in place; caller must assign
    return;
  }
  const parentPointer =
    segments.length === 1 ? "" : "/" + segments.slice(0, -1).map(encodeSegment).join("/");
  const lastSegment = segments[segments.length - 1];
  const parent = getValue(data, parentPointer);
  if (parent === null || typeof parent !== "object") return;
  if (Array.isArray(parent)) {
    const i = parseInt(lastSegment, 10);
    if (String(i) === lastSegment && i >= 0) {
      (parent as unknown[])[i] = value;
    }
  } else {
    (parent as Record<string, unknown>)[lastSegment] = value;
  }
}

/** Get the schema at the given pointer (resolves properties and items). */
export function getSchemaAtPath(schema: JSONSchema, pointer: string): JSONSchema | undefined {
  const segments = pointerSegments(pointer);
  if (segments.length === 0) return schema;
  let current: JSONSchema | undefined = schema;
  for (const seg of segments) {
    if (!current || typeof current !== "object") return undefined;
    const c = current as Record<string, unknown>;
    const type = c.type;
    const isArraySchema = type === "array" || (Array.isArray(type) && (type as string[]).includes("array"));
    if (isArraySchema && c.items && typeof c.items === "object" && !Array.isArray(c.items)) {
      current = c.items as JSONSchema;
    } else if (c.properties && typeof c.properties === "object") {
      const props = c.properties as Record<string, unknown>;
      current = props[seg] as JSONSchema | undefined;
    } else {
      return undefined;
    }
  }
  return current;
}
