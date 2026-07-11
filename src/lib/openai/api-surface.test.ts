import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { RESPONSE_CREATE_PARAM_COVERAGE } from "@/lib/openai/api-surface";

// Drift check: parses ResponseCreateParamsBase from the INSTALLED openai SDK
// type definitions and compares it against our coverage ledger. When an SDK
// update adds a parameter, this test fails and lists it, prompting a
// classification (editable / fixed / excluded / deferred / internal) plus,
// for user-visible ones, settings UI + help text.

function readSdkResponseCreateParams(): string[] {
  // The openai package's export map hides .d.ts paths from require.resolve,
  // so read the file relative to the repo root (vitest runs from there).
  const definitionPath = join(
    process.cwd(),
    "node_modules/openai/resources/responses/responses.d.ts",
  );
  const source = readFileSync(definitionPath, "utf8");
  const interfaceStart = source.indexOf(
    "export interface ResponseCreateParamsBase",
  );

  if (interfaceStart === -1) {
    throw new Error(
      "ResponseCreateParamsBase not found in the openai SDK type definitions.",
    );
  }

  const body = source.slice(
    interfaceStart,
    source.indexOf("\n}", interfaceStart),
  );
  const keys = new Set<string>();

  // Top-level members are indented with exactly 4 spaces in the published
  // .d.ts; nested object literal members are indented further.
  for (const match of body.matchAll(/^ {4}(?:readonly )?([a-z_]+)\??:/gmu)) {
    keys.add(match[1]);
  }

  if (!keys.has("model") || !keys.has("input")) {
    throw new Error(
      "SDK parsing produced an implausible parameter list; the .d.ts layout may have changed.",
    );
  }

  return [...keys].sort();
}

describe("Responses API surface coverage", () => {
  const sdkParams = readSdkResponseCreateParams();
  const coveredParams = Object.keys(RESPONSE_CREATE_PARAM_COVERAGE).sort();

  it("classifies every parameter the installed SDK exposes", () => {
    const unclassified = sdkParams.filter(
      (param) => !(param in RESPONSE_CREATE_PARAM_COVERAGE),
    );

    // A failure here means an openai SDK update introduced new create
    // parameters. Decide how each should be handled, add it to
    // RESPONSE_CREATE_PARAM_COVERAGE, and (for editable/fixed/excluded) add
    // the matching Settings UI row and Japanese help text in
    // src/lib/openai/setting-help.ts.
    expect(unclassified).toEqual([]);
  });

  it("does not classify parameters the SDK no longer has", () => {
    const stale = coveredParams.filter((param) => !sdkParams.includes(param));

    expect(stale).toEqual([]);
  });
});
