# Apps4Kids — Asset, Code & Runtime License Policy

This policy defines strict licensing and runtime boundaries for `Apps4Kids` to keep future **iOS App Store commercialization** legally clean and unencumbered.

## 1. Consumer Runtime vs. Asset Creation Boundary

- **Consumer Runtime (Strict):** The shipped application (browser PoC and future iOS app) must run **100% offline** with **zero cloud AI** and **zero external runtime API calls**. Local open-license speech recognition models (e.g., Apache-2.0 acoustic/STT models) are permitted only when bundled/cached locally with zero runtime network traffic.
- **Offline Asset Creation (Permitted):** Offline or AI-assisted tooling may be used during development to author illustrations, sound effects, or prerecorded voice clips, provided the resulting static files are committed/bundled cleanly with clear commercial rights and no disallowed third-party license encumbrances.

## 2. Allowed Licenses (Permissive Only)

All runtime source code, speech models, illustrations, sound effects, and prerecorded audio must use one of the following:

- **Original author-created works** (owned by `kentch2013` / project contributors under the root MIT `LICENSE`)
- **CC0 1.0 / Public Domain** (preferred for illustrations, icons, and SFX)
- **MIT**
- **Apache-2.0**
- **BSD** (2-Clause or 3-Clause)
- **ISC / Unlicense / Zlib** (permissive equivalents)
- **CC-BY 4.0** (only when attribution is recorded in `assets/ATTRIBUTION.json` and no ShareAlike/NC/ND restriction applies; prefer `CC0-1.0` or `Original` to avoid end-user attribution UI overhead — if any `CC-BY-4.0` asset is introduced, auto-generate a parent-gated Credits/Licenses screen directly from `assets/ATTRIBUTION.json`)

## 3. Disallowed Licenses (Hard Block)

Do **not** import, vendor, or bundle any dependency, model, icon pack, or audio clip licensed under:

- **GPL** (v2 / v3)
- **AGPL** (v3)
- **LGPL** (where static linking or iOS App Store distribution restrictions apply)
- **CC-BY-SA** (ShareAlike / copyleft media packs such as OpenMoji)
- **Creative Commons NC** (NonCommercial)
- **Creative Commons ND** (NoDerivatives)
- **Unknown / unlicensed** assets scraped without verifiable license provenance

## 4. Attribution Manifest Contract (`assets/ATTRIBUTION.json`)

Every third-party asset added under `assets/` (and optionally original assets for completeness) must have an entry in `assets/ATTRIBUTION.json` following this JSON structure:

```json
{
  "schema_version": 1,
  "assets": [
    {
      "path": "assets/audio/sfx/bop.mp3",
      "title": "Soft Cartoon Bop",
      "author": "Author or Studio Name",
      "source_url": "https://example.org/asset-page",
      "license": "CC0-1.0",
      "license_url": "https://creativecommons.org/publicdomain/zero/1.0/",
      "notes": "Trimmed to 180ms mono 16kHz"
    }
  ]
}
```

### Required Entry Fields

| Field | Type | Requirement |
| :--- | :--- | :--- |
| `path` | string | Repo-relative path to the asset file under `assets/` |
| `title` | string | Human-readable asset title |
| `author` | string | Creator or organization name (`"kentch2013"` for original assets) |
| `source_url` | string | Canonical source URL (`"original"` for author-created assets) |
| `license` | string | Exact SPDX identifier from Allowed Licenses (`CC0-1.0`, `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD`, `Unlicense`, `Zlib`, `CC-BY-4.0`, or `Original`) |
| `license_url` | string | Canonical URL for the license text (or `"LICENSE"` for repo MIT) |
| `creation_method` | string | Provenance category: `"original_human"`, `"third_party_permissive"`, `"offline_ai_assisted"`, or deterministic local PoC generators (`"procedural_pcm_synthesis"`, `"procedural_svg_generator"`, `"procedural_tone_fallback"`, `"offline_sapi_tts_poc_placeholder"`) |
| `commercial_terms_verified` | boolean | Must be `true` for all shippable assets (mandatory `true` for `"offline_ai_assisted"`; `false` permitted only for temporary `"offline_sapi_tts_poc_placeholder"` browser PoC clips before App Store release) |
| `notes` | string | Optional modification or provenance notes |

### Speech Engine vs. Pretrained Model Weight Dual-License Rules

Open-source offline speech engines (e.g., Vosk, Sherpa-ONNX) typically license their runtime code under `Apache-2.0`, while individual pretrained acoustic models or training corpora in their model zoos can carry stricter or non-commercial licenses (`CC-BY-NC`, `CC-BY-SA`, or research-only terms).

Every bundled acoustic, VAD, or STT model entry in `assets/ATTRIBUTION.json` (flagged with `asset_type: "speech_model"` or stored under `assets/models/`) MUST explicitly record:

- `engine_license`: permissive SPDX license of the speech runtime engine (e.g., `"Apache-2.0"`)
- `model_weights_license`: permissive SPDX license of the specific pretrained model weights (e.g., `"Apache-2.0"`, `"CC0-1.0"`, `"MIT"`)
- `source_url`: canonical upstream model distribution URL

## 5. Runtime Offline Enforcement & Apple App Store Kids Category Checklist

Permissive licensing alone does not guarantee zero runtime network calls or Apple App Store Kids Category approval. Before any App Store submission, verify:

- **Strict Browser PoC CSP:** `web-poc/index.html` and `web-poc/spike-voice/index.html` enforce `default-src 'self'` and `connect-src 'self'`.
- **Zero Hardcoded Runtime Network URLs:** Consumer bundles under `web-poc/` contain zero hardcoded `http://` or `https://` runtime fetch/asset URLs (verified statically by `scripts/validate-license-policy.js`).
- **Parental Gates:** Any external link, settings screen, or future Credits/Licenses view sits behind a child-resistant parental gate.
- **Zero Third-Party Analytics or Ad SDKs:** No telemetry, crash reporters, ad networks, or behavioral tracking SDKs are linked or bundled.
- **Explicit Microphone Privacy String:** Native iOS builds declare a clear, child-appropriate `NSMicrophoneUsageDescription` explaining on-device offline speech gameplay with zero audio upload.

## 6. Verification

Run the deterministic repo compliance validators and unit tests before opening or merging any PR:

```bash
node scripts/validate-curriculum.js
node scripts/validate-license-policy.js
node test/license-policy.test.js
```
