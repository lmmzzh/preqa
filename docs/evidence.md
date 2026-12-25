# Local evidence contract · schema 1

PreQA imports observations. It never executes a string from an evidence file. An actor must actually perform the checks and establish the app identity. The tool checks consistency of the supplied records. It cannot prove an asserted build, image provenance or the truth of a human observation on its own.

## Freeze and ingest

Start with `preqa prepare --run demo1` outside your app's source tree. Open the printed directory. The draft contains a navigation skeleton, deliberately missing identity and observations. Fill in plan.json and freeze it **before** interaction.

```sh
preqa plan --plan plan.json
preqa import --plan plan.json --source .
preqa report --run demo1
```

Use `--session ID` to import one session. When importing without it, the CLI attempts every declared session and records missing proof. Unseen sessions in a partial report are incomplete. A frozen plan and an imported session are immutable for that run ID. For a changed plan, fixed attachment, or unplanned rerun choose another run ID and keep the first report. For planned repeats, reserve the retest sessions in advance. Their parent must be an initial session on the same target containing those cases. Reimporting identical session rows and hashes is safe. Reports need no connected device. Keep the entire report folder together.

The app-independent example in [examples/plan.json](../examples/plan.json) demonstrates three checks. Its missing capture and failed assertion are intentional. Only the example report uses synthetic images.

## Plan fields

- `schema` is 1. Set a unique `id`, `project`, exact `build`, `scope`, and `gaps` (array). List missing requirements, unavailable services and deferred manual checks. Model any mandatory missing check as a required case. A gap by itself is descriptive.
- Each case has `id`, `source` (a requirement reference or explicit exploratory basis), `expected`, boolean `required`, and nonempty `evidence` names. Split separate business branches into separate IDs. IDs use letters, digits, hyphens and underscores, starting with a letter or digit. Never include secrets.
- Each session has `id`, `folder` relative to the source directory, `kind` (sim or xcode), `role` (initial, retest or probe), positive `round`, `device`, `os` and `cases`. Add `parent` for retests. Record the actual model and OS. For native exports add `scheme`. Use one native export per folder.
- Store only redacted, local evidence. No symlinks or absolute attachment paths. Individual attachments are limited to 32 MiB. The input directory is trusted by the operator. Never import an untrusted native Xcode bundle.

## Simulator or assisted capture

In each simulator folder save result.json with `version` matching build, `device`, `os`, and `attempts`. Each attempt must have a unique round, case-keyed `checks` with booleans matching the case's check names, `results` and `files` mapping capture names to objects with a lower-case SHA-256 field named `sha256`. An older export may supply a driver string ending in “ • MODEL • iOS VERSION” instead of device and os.

Under r1/ (or r2/ etc.) provide steps.json containing an array with step, actor, action, timestamp, expected and observed state. Include a nonempty action. Every planned capture needs NAME.png and NAME.txt, its matching UI tree. Use `shasum -a 256 NAME.png` for image digests. Capture names follow the ID rules. Include the raw action trace even when verification stops. Reset only isolated samples. Never retry an uncertain write.

Use PASS for all observed checks true, FAIL for a confirmed failed assertion, BLOCKED for unmet preconditions, and INCOMPLETE when no observation is available. Incomplete evidence takes precedence over an unverified claim. A contradictory PASS or FAIL is marked REVIEW. These are recorded observations, not pixel recognition.

## XCUITest export

Export the test's own named attachments and filtered actions from Xcode. Supply both results.json and actions.txt. Version 0.1 does not extract attachments from a bare bundle or create test targets. A minimal session looks like this.

```json
{"id":"handset","folder":"phone","kind":"xcode","role":"initial","round":1,
 "device":"Example phone","os":"18.0","scheme":"SampleUI","cases":["open"]}
```

Its case sets `test` to the exact identifier, e.g. `SampleTests/testOpen()`, `evidence` to the list of exact exported image names, and optionally `actions` to literal action markers inside this test's log segment. The optional `blockedBy` is a specific error substring for a known prerequisite failure. Never use an assertion message for it. Failed native tests with no matching blocker require review. The original state stays visible.

### Screenshots from interrupted tests (0.1.1)

For a failed test in a single-test session, export only that attempt's attachments. PreQA keeps the dedicated images named `Unexpected screen` and `Check failed` first. It also keeps available planned images with exact, case-sensitive names, in plan order. Each is labeled `Step screenshot` with its original name. A step image shows an observation during the test. Its position does not establish capture time or the moment of failure. A dedicated image listed in the plan appears only once.

If the test stopped before a planned capture, leave that image out of the export. Missing steps alone do not change REVIEW or BLOCKED. If no screenshot is available, the report says so. An ambiguous step name or a declared attachment that fails validation yields INCOMPLETE with the test error and attachment diagnostics. Passed tests still require every planned capture.

In multi-test exports, the image list has no test identifiers. Failed rows keep only the dedicated images under the existing session-wide convention. These images may belong to another test. Use separate sessions and exports for unambiguous attribution. To review an older failure with the new rules, import a copy under a fresh run ID. Existing snapshots are never backfilled.

### Example export

```json
{
  "build":"1.0 (1)", "scheme":"SampleUI", "device":"Example phone", "os":"18.0",
  "result":"Passed",
  "counts":{"total":1,"passed":1,"failed":0,"skipped":0,"notRun":0},
  "results":[{"identifier":"SampleTests/testOpen()","state":"Passed","errorMessages":[]}],
  "images":[{"name":"Home","file":"home.png","sha256":"replace-with-actual-image-digest"}]
}
```

Use the XCTest log convention in actions.txt, with the action lines followed by the corresponding test completion line.

```text
Tap "Open" Button
Test Case '-[SampleUI.SampleTests testOpen]' passed (1.000 seconds).
```

If present, `xcresult` is a relative .xcresult path in the export. The CLI runs Apple's local xcresulttool via xcrun on macOS and compares the summary, single destination, test identities and outcomes. A missing declared bundle fails closed. Without it the report explicitly relies on the export. A session may pin `deviceHash` (SHA-256 of deviceId, also required in portable data when pinned) or `script` (matches testFileSHA256). For older data without build, supply session `receipt` relative to the source root containing appVersion. Use separate folders when upgrading scripts.

## Reading results

The exit status is scoped to required items. 1 confirmed failure has priority over 2 blocked or incomplete, then 3 needs review, then 0 all required slots passed. Input or execution errors also return 2 on stderr. Probes never decide the outcome. An initial failure remains even after successful retests. A design review, live backend acceptance, signed build provenance and QA handoff each require separate evidence.

Snapshots include the captured files and may contain sensitive material. Check screenshots and raw logs separately before sharing. Uninstall keeps this history. The CLI stores runs under `~/Library/Application Support/PreQA/runs/`, drafts under drafts/ and local preferences under projects/.
