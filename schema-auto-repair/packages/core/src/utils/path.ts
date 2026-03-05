/**
 * JSON Pointer (RFC 6901) path helpers.
 */

/** Join a path segment to a base pointer (e.g. /user + age => /user/age). */
export function joinPointer(base: string, segment: string): string {
  if (base === "") return `/${segment}`;
  return base.endsWith("/") ? `${base}${segment}` : `${base}/${segment}`;
}

/** Get parent pointer (e.g. /user/age => /user). */
export function parentPointer(pointer: string): string {
  const last = pointer.lastIndexOf("/");
  if (last <= 0) return "";
  return pointer.slice(0, last);
}
