# Repair policy profiles: strict, pragmatic, etl

The repair engine uses a **policy profile** (`strict`, `pragmatic`, or `etl`) to decide how aggressively to fix invalid data. All behavior is deterministic (no LLM).

---

## strict

**Goal:** Do not guess. Only apply repairs that are unambiguous and safe.

| Behavior | strict |
|----------|--------|
| **Type coercion** | String ↔ number/integer and string `"true"`/`"false"` → boolean only. **No** 0/1 → boolean. |
| **Empty string → null** | Not applied. Empty string is left as-is. |
| **Normalize date** | If the value cannot be parsed as a date, **no change** (leave invalid). |
| **Unknown fields** | Handled by `options.unknownFieldPolicy` (drop / preserve / extras). Same as other profiles. |
| **Normalize keys** | Always runs (trim + sanitize). Same as other profiles. |
| **Required but missing** | V1 does not synthesize values. Error remains; no new field is added. |

Use **strict** when the source is trusted and you prefer failing validation over guessing.

---

## pragmatic

**Goal:** Be helpful for typical API/UI data: coerce common mistakes and normalize empty strings.

| Behavior | pragmatic |
|----------|-----------|
| **Type coercion** | Same as strict, **plus** numeric 0/1 → boolean (1 → true, 0 → false). |
| **Empty string → null** | Applied for string-typed (or string\|null) fields. `""` becomes `null`. |
| **Normalize date** | If the value can be parsed as a date, output ISO-8601. If not, **no change**. |
| **Unknown fields** | Same as strict (driven by `options.unknownFieldPolicy`). |
| **Normalize keys** | Same as strict. |
| **Required but missing** | Same as strict (no synthesis in V1). |

Use **pragmatic** for user input or external APIs where minor type/format mistakes are common.

---

## etl

**Goal:** Maximize data retained and normalized for pipelines; treat unknown and unparseable values in a way that keeps the pipeline running.

| Behavior | etl |
|----------|-----|
| **Type coercion** | Same as pragmatic (including 0/1 → boolean). |
| **Empty string → null** | Same as pragmatic. |
| **Normalize date** | Same as pragmatic (parse to ISO-8601 when possible; otherwise leave as-is). |
| **Unknown fields** | Same as strict/pragmatic. Use `unknownFieldPolicy: "extras"` to move extra keys into `_extras` (or `options.extrasKey`). |
| **Normalize keys** | Same as strict/pragmatic. |
| **Required but missing** | Same as strict/pragmatic (no synthesis in V1). |

Use **etl** when you want to normalize as much as possible and, with `extras`, keep unknown fields instead of dropping them.

---

## Summary table

| Operation | strict | pragmatic | etl |
|-----------|--------|-----------|-----|
| Coerce string → number/boolean | ✅ | ✅ | ✅ |
| Coerce 0/1 → boolean | ❌ | ✅ | ✅ |
| Empty string → null | ❌ | ✅ | ✅ |
| Date → ISO-8601 (when parseable) | ✅ | ✅ | ✅ |
| Date unparseable | No change | No change | No change |
| Unknown fields | Via options | Via options | Via options |
| Normalize keys (trim, sanitize) | ✅ | ✅ | ✅ |
| Synthesize required fields | ❌ (V1) | ❌ (V1) | ❌ (V1) |

---

## Options that affect behavior

- **`unknownFieldPolicy`** (`"drop"` | `"preserve"` | `"extras"`): what to do with properties not in the schema. Independent of profile; use with any of strict/pragmatic/etl.
- **`extrasKey`**: when `unknownFieldPolicy: "extras"`, the key under which to collect unknown properties (default `_extras`).
- **`maxSteps`**: max repair iterations (default 10).
